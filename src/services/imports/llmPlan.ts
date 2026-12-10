import type { CurriculumPlan, CourseCategory } from '@/types'
import type { StructuredPlan, RuleExpression } from '@/types/structured'
import { createId } from '@/utils/id'
import { formatNow } from '@/utils/format'
import { cloneData } from '@/utils/clone'
import { suggestedTerm } from './academicTerm'
export { suggestedTerm } from './academicTerm'

function academicRole(name: string): CourseCategory['academicRole'] {
  if (/课堂教学/.test(name)) return 'classroom'
  if (/^(实践教学|实践环节)/.test(name)) return 'practical'
  if (/专业.*选修/.test(name)) return 'professional_elective'
  if (/通识.*选修/.test(name)) return 'general_elective'
  if (/个性化/.test(name)) return 'personalized'
}
function expressionCategory(node: RuleExpression, source: StructuredPlan): string | null {
  if ('selector' in node && node.selector.kind === 'set') {
    if (node.selector.categoryIds.length === 1) return node.selector.categoryIds[0]!
    const course = source.courses.find(course => node.selector.kind === 'set' && node.selector.courseIds.includes(course.id))
    if (course) return course.categoryId
  }
  if (node.op === 'COURSE') return source.courses.find(course => course.id === node.courseId)?.categoryId ?? null
  return null // 组合规则归于整套方案，保留原始逻辑而不强塞进某个类别。
}

export function adaptStructuredPlan(source: StructuredPlan, filename: string, enrollment: number | null): CurriculumPlan {
  let rootId = 'llm:root'
  while (source.categories.some(category => category.id === rootId)) rootId += '_'
  const categories: CourseCategory[] = [
    { id: rootId, name: '主修培养要求', parentId: null, requiredCredits: source.totalRequiredCredits, countsTowardTotal: false, description: '', showCreditValues: true },
    ...source.categories.map(category => ({ ...category, parentId: category.parentId ?? rootId, academicRole: academicRole(category.name), showCreditValues: category.requiredCredits != null })),
  ]
  function addChoice(node: RuleExpression, ruleId: string, path: number[] = []) {
    if ('children' in node) node.children.forEach((child, index) => addChoice(child, ruleId, [...path, index]))
    if (node.op !== 'OR') return
    const leaves = node.children
    const selected = leaves.map(node => {
      if (node.op !== 'CREDITS' || node.selector.kind !== 'set' || node.selector.courseIds.length) return undefined
      const selector = node.selector
      const pool = selector.poolIds.length === 1 ? source.coursePools.find(pool => pool.id === selector.poolIds[0]) : null
      const id = selector.categoryIds.length === 1 && !selector.poolIds.length ? selector.categoryIds[0] : !selector.categoryIds.length && pool?.categoryIds.length === 1 && !pool.courseIds.length ? pool.categoryIds[0] : null
      return categories.find(category => category.id === id)
    })
    if (!selected.every(Boolean) || new Set(selected.map(category => category!.id)).size !== selected.length || new Set(selected.map(category => category!.parentId)).size !== 1) return
    let id = 'llm:choice:' + ruleId + ':' + path.join('.')
    while (categories.some(category => category.id === id)) id += '_'
    const values = leaves.map(node => node.op === 'CREDITS' ? node.min : null)
    const parent = categories.find(category => category.id === selected[0]!.parentId)
    const siblings = categories.filter(category => category.parentId === parent?.id)
    if (parent && siblings.length === selected.length && siblings.every(category => selected.some(item => item!.id === category.id))) {
      parent.childOperator = 'OR'
      return
    }
    categories.push({ id, name: node.label, parentId: selected[0]!.parentId, requiredCredits: values.every(value => value === values[0]) ? values[0]! : null, countsTowardTotal: false, description: '任选一个分支满足', childOperator: 'OR', showCreditValues: true })
    selected.forEach(category => { category!.parentId = id })
  }
  source.rules.filter(rule => rule.scope === 'major' && rule.modality === 'required').forEach(rule => addChoice(rule.expression, rule.id))
  const sources = new Set<string>()
  for (const row of [...source.categories, ...source.courses, ...source.rules, ...source.coursePools, ...source.creditTransfers, ...source.issues]) row.sourceIds.forEach(id => sources.add(id))
  const plan: CurriculumPlan = {
    id: createId('plan'), name: source.name, major: source.major, applicableYear: source.applicableYear ?? '-', version: source.version ?? '-',
    status: 'confirmed', totalRequiredCredits: source.totalRequiredCredits ?? 0, totalCreditsKnown: source.totalRequiredCredits != null,
    categories, groups: [], courses: source.courses.map(course => ({
      id: course.id, code: course.code ?? '', name: course.name, credits: course.credits ?? 0, creditsKnown: course.credits != null,
      suggestedSemester: suggestedTerm(course.suggestedSemester, enrollment), courseType: course.courseType === 'required' ? 'required' : 'elective',
      categoryId: course.categoryId, groupId: null, sourceCourseCategory: source.categories.find(category => category.id === course.categoryId)?.name ?? null,
      courseNatureLabel: course.courseType === 'required' ? '必修' : course.courseType === 'elective' ? '选修' : '性质待核对',
    })),
    rules: source.rules.filter(rule => rule.modality === 'required' && ['major', 'unknown'].includes(rule.scope)).map(rule => ({
      id: rule.id, name: rule.name, categoryId: expressionCategory(rule.expression, source) ?? rootId, type: 'expression', expression: rule.expression,
      requiredValue: 0, unit: 'none', description: rule.condition, courseIds: [], groupId: null, sourceId: rule.sourceIds[0] ?? '', unsupportedReason: '',
    })),
    sources: [...sources].map(id => ({ id, fileName: filename, location: id, excerpt: '', isDemo: false })),
    updatedAt: formatNow(), note: '由上传的培养方案结构化生成。歧义及未能自动判断的条件保留为待核对。', basedOnVersion: null,
    structured: cloneData(source), rootCategoryId: rootId, ruleSelections: {},
  }
  for (const category of source.categories) {
    const required = source.courses.filter(course => course.categoryId === category.id && course.courseType === 'required')
    if (!required.length) continue
    let id = 'llm:required:' + category.id
    while (plan.rules.some(rule => rule.id === id)) id += '_'
    plan.rules.push({ id, categoryId: category.id, name: category.name + '必修课程', type: 'required_courses', requiredValue: required.length, unit: 'course', description: '课程表标明的主修必修课程', courseIds: required.map(course => course.id), groupId: null, sourceId: category.sourceIds[0] ?? '', unsupportedReason: '' })
  }
  return plan
}
