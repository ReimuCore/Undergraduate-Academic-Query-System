import type { CourseAttempt, CurriculumPlan, PlanCourse } from '@/types'
import type { StructuredRule } from '@/types/structured'
import { courseCompositions } from '../../config/courseCompositions.ts'
import type { CourseCompositionDefinition } from '../../config/courseCompositions.ts'

const key = (value: string) => value.normalize('NFKC').replace(/[\s()（）]/g, '').toLowerCase()
const digits = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']
function partNumber(name: string, definition: CourseCompositionDefinition) {
  const text = key(name), base = [...definition.componentBaseNames].sort((a, b) => key(b).length - key(a).length).find(name => text.startsWith(key(name)))
  if (!base) return null
  const suffix = text.slice(key(base).length)
  const value = /^\d+$/.test(suffix) ? Number(suffix) : digits.indexOf(suffix) + 1 || roman.indexOf(suffix) + 1
  return value > 0 && value <= definition.componentCount ? value : null
}

/** 生成目录与认定关系，不生成任何考试记录，也不修改模型原始结果。 */
export function applyCourseCompositions(plan: CurriculumPlan, attempts: CourseAttempt[], definitions = courseCompositions) {
  for (const definition of definitions) {
    if (!Number.isInteger(definition.componentCount) || definition.componentCount < 1) continue
    const aggregates = plan.courses.filter(course => !course.importedExtra && definition.aggregateNames.some(name => key(name) === key(course.name)))
    if (aggregates.length !== 1) continue // 多套同名总课不猜测适用对象。
    const aggregate = aggregates[0]!, categoryId = 'composition:' + definition.id + ':' + aggregate.id
    const category = plan.categories.find(category => category.id === categoryId)
    if (category && category.completionCourseId !== aggregate.id) continue
    const parentId = aggregate.categoryId === categoryId ? category?.parentId : aggregate.categoryId
    if (!parentId || !plan.categories.some(category => category.id === parentId)) continue
    const components: PlanCourse[] = []
    let ambiguous = false
    for (let index = 1; index <= definition.componentCount; index++) {
      const existing = plan.courses.filter(course => !course.importedExtra && partNumber(course.name, definition) === index)
      if (existing.length > 1) { ambiguous = true; break }
      const id = aggregate.id + ':component:' + index
      const records = attempts.filter(row => row.recognitionStatus !== 'excluded' && partNumber(row.courseName, definition) === index)
      const codes = [...new Set(records.map(row => row.courseCode).filter(Boolean))]
      const component: PlanCourse = existing[0] ?? {
        id, code: codes.length === 1 ? codes[0]! : '', name: definition.componentBaseNames[0] + '（' + index + '）', credits: 0,
        creditsKnown: true, categoryId, suggestedSemester: '', courseType: 'required', groupId: null,
      }
      components.push(component)
    }
    if (ambiguous) continue
    if (!category) plan.categories.push({
      id: categoryId, name: aggregate.name, parentId, requiredCredits: aggregate.creditsKnown === false ? null : aggregate.credits,
      countsTowardTotal: false, description: '全部必修分项通过后计入总课程学分', showCreditValues: true, childOperator: 'AND', completionCourseId: aggregate.id,
    })
    else { category.requiredCredits = aggregate.creditsKnown === false ? null : aggregate.credits; category.completionCourseId = aggregate.id }
    aggregate.categoryId = categoryId
    aggregate.completionChildIds = components.map(course => course.id)
    for (const component of components) {
      if (component.completionParentId && !component.code) {
        const codes = [...new Set(attempts.filter(row => row.recognitionStatus !== 'excluded' && key(row.courseName) === key(component.name)).map(row => row.courseCode).filter(Boolean))]
        if (codes.length === 1) component.code = codes[0]!
      }
      component.categoryId = categoryId; component.courseType = 'required'; component.courseNatureLabel = '必修'
      component.completionParentId = aggregate.id; component.credits = 0; component.creditsKnown = true
      if (!plan.courses.includes(component)) plan.courses.push(component)
    }
    for (const row of attempts) {
      if (row.recognitionStatus === 'excluded' || row.transcriptMatch === 'manual') continue
      const index = partNumber(row.courseName, definition), component = index == null ? null : components[index - 1]
      if (!component) continue
      // 不覆盖已按明确课号对应的另一门真实课程。
      const mapped = plan.courses.find(course => course.id === row.recognizedCourseId && !course.importedExtra)
      if (mapped && mapped.id !== component.id && !mapped.completionParentId && mapped.id !== aggregate.id) continue
      row.recognizedCourseId = component.id; row.categoryId = categoryId
      row.recognizedCredits = 0; row.recognitionStatus = row.outcome === 'passed' ? 'recognized' : 'unspecified'
      row.transcriptMatch = 'component'; row.codeMismatchPending = false; row.classificationReview = null
      row.nameMismatchPending = false
      row.candidateCourseIds = [component.id]; row.reason = '必修分项对应：' + row.courseName + ' → ' + aggregate.name
      row.transcriptNotes = [row.reason]
    }
    const ruleId = 'composition:required:' + aggregate.id
    const rule = {
      id: ruleId, categoryId, name: aggregate.name + ' · ' + components.length + ' 项必修', type: 'required_courses' as const,
      requiredValue: components.length, unit: 'course' as const, description: '各分项分别取最高成绩，全部通过后完成总课程',
      courseIds: aggregate.completionChildIds, groupId: null, sourceId: '', unsupportedReason: '', completionCourseId: aggregate.id,
    }
    const existing = plan.rules.findIndex(rule => rule.id === ruleId)
    if (existing < 0) plan.rules.push(rule)
    else plan.rules[existing] = rule
  }
}

/** 本地业务规则与原文结构化规则分别保存，展示时使用相同规则树。 */
export function completionRules(plan: CurriculumPlan): StructuredRule[] {
  return (plan.rules ?? []).filter(rule => rule.completionCourseId).map(rule => ({
    id: rule.id, name: rule.name, scope: 'major', modality: 'required', condition: rule.description, sourceIds: [],
    expression: { op: 'AND', label: '全部必修分项通过', children: rule.courseIds.map(id => ({ op: 'COURSE', courseId: id, label: plan.courses.find(course => course.id === id)?.name ?? id })) },
  }))
}
