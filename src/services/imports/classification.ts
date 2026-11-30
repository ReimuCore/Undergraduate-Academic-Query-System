import type { CourseAttempt, CurriculumPlan, StudentProfile } from '@/types'
import { courseNameKey, highestAttempt, matchTranscriptCourse, normalizeDeferredAttempt, summarizeCourseHistory } from '../transcript.ts'
import { suggestedTerm } from './academicTerm.ts'
import { matchPhysicalEducation } from './physicalEducation.ts'
import { applyCourseCompositions } from './courseComposition.ts'

export const IMPORT_REVISION = 9
export const enrollmentYearFromStudentNumber = (value: string | null | undefined) => /^\d{2,}$/.test(value?.trim() ?? '') ? 2000 + Number(value!.trim().slice(0, 2)) : null
const normalized = (text: string) => text.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '').replace(/课程|模块|课组|类别|归属/g, '').replace(/课$/, '').toLowerCase()

export function categoryPath(plan: CurriculumPlan, id: string) {
  const path: string[] = [], visited = new Set<string>()
  while (id && !visited.has(id)) {
    visited.add(id)
    const category = plan.categories.find(category => category.id === id)
    if (!category) break
    path.unshift(category.name); id = category.parentId ?? ''
  }
  return path
}
export function assignableCategories(plan: CurriculumPlan) {
  return plan.categories.filter(category => category.id !== plan.rootCategoryId && !['classroom', '课堂教学', '主修培养要求'].includes(category.id) && !/^(课堂教学|主修培养要求)$/.test(category.name))
}
export const categoryOptionLabel = (plan: CurriculumPlan, id: string) => categoryPath(plan, id).slice(plan.rootCategoryId ? 1 : 0).join(' / ')

function categoryFor(row: CourseAttempt, plan: CurriculumPlan) {
  const source = row.sourceCourseCategory ?? '', group = row.sourceCourseGroup ?? ''
  const general = /通识.*选修|公选/.test(source) || row.courseNature === '公选'
  const personal = /个性化/.test(source)
  if (!general && !personal) return null // 旧版必修课、同名异码课程仍需人工认定。
  const possible = plan.categories.filter(category => general ? /通识.*选修/.test(category.name) : /个性化/.test(category.name))
  const family = possible.filter(category => !possible.some(other => other.id !== category.id && categoryPath(plan, category.parentId ?? '').includes(other.name)))
  if (family.length !== 1) return null
  const root = family[0]!
  const descendants = plan.categories.filter(category => category.id !== root.id && categoryPath(plan, category.id).includes(root.name))
  const text = normalized(group)
  const exact = text ? descendants.filter(category => normalized(category.name) === text) : []
  if (exact.length === 1) return { category: exact[0]!, review: null }
  // 只有原始字段明确写了公共艺术/五史，才自动进入相应必需模块。
  const explicit = [group, row.courseName].filter(value => /[\[【].*(公共艺术|五史)/.test(value ?? '') || /公共艺术|五史/.test(group)).join(' ')
  const special = descendants.filter(category => /公共艺术/.test(category.name) && /公共艺术/.test(explicit) || /五史/.test(category.name) && /五史/.test(explicit))
  if (special.length === 1) return { category: special[0]!, review: null }
  if (general && /创新.*创意.*创业/.test(group)) {
    const other = descendants.filter(category => /其他/.test(category.name))
    if (other.length === 1) return { category: other[0]!, review: null }
  }
  if (personal) return { category: root, review: null }
  return { category: root, review: '已按成绩单计入通识总学分；' + (group ? '原课程归属为“' + group + '”，' : '') + '具体子模块待确认，不自动认定为公共艺术或五史。' }
}

export function inferStudentIdentity(attempts: CourseAttempt[]) {
  const unique = (key: string) => {
    const values = [...new Set(attempts.map(row => row.transcriptFields?.[key]?.trim()).filter((value): value is string => Boolean(value)))]
    return values.length === 1 ? values[0]! : null
  }
  const studentNumber = unique('学号')
  return { name: unique('姓名'), studentNumber, enrollmentYear: enrollmentYearFromStudentNumber(studentNumber) }
}

/** 可在新导入和旧档案升级时重复执行，保持人工认定、原始成绩与模型结果不变。 */
export function enrichImportedData(plan: CurriculumPlan, attempts: CourseAttempt[], student?: StudentProfile) {
  if (student) {
    const identity = inferStudentIdentity(attempts)
    if (identity.name && ['我的学业档案', '我的成绩单档案', '-'].includes(student.name)) student.name = identity.name
    if (identity.studentNumber && ['本机档案', '-', ''].includes(student.studentNumber)) student.studentNumber = identity.studentNumber
    const year = identity.enrollmentYear ?? enrollmentYearFromStudentNumber(student.studentNumber)
    if (year != null) student.enrollmentYear = year
    if (student.institution === '未提供') student.institution = '-'
    const rawCourses = new Map(plan.structured?.courses.map(course => [course.id, course]) ?? [])
    for (const course of plan.courses) {
      const raw = rawCourses.get(course.id)
      if (raw) course.suggestedSemester = suggestedTerm(raw.suggestedSemester, student.enrollmentYear)
    }
  }
  for (const row of attempts) normalizeDeferredAttempt(row)
  applyCourseCompositions(plan, attempts)
  matchPhysicalEducation(attempts, plan.courses)
  const replacedCodes = new Set(attempts.filter(row => ['physical_education', 'component'].includes(row.transcriptMatch ?? '')).map(row => row.courseCode))
  const referenced = new Set(attempts.map(row => row.recognizedCourseId))
  plan.courses = plan.courses.filter(course => !course.importedExtra || !replacedCodes.has(course.code) || referenced.has(course.id))
  for (const row of attempts) {
    const fields = row.transcriptFields ?? {}
    row.sourceCourseGroup ??= fields['课程归属'] || null
    row.examType ??= fields['成绩性质'] || row.studyStatusSource || null
    row.gradeNote ??= fields['成绩备注'] || null
    row.teachingClass ??= fields['教学班'] || null
    const weighted = fields['学分绩点']
    row.weightedGradePoint ??= weighted && /^\d+(?:\.\d+)?$/.test(weighted) ? Number(weighted) : null
    const catalog = plan.courses.filter(course => !course.importedExtra)
    const mapped = plan.courses.find(course => course.id === row.recognizedCourseId)
    if (row.recognitionStatus !== 'excluded' && row.transcriptMatch !== 'manual' && (!mapped || mapped.importedExtra)) {
      const match = matchTranscriptCourse({ code: row.courseCode, name: row.courseName, credits: row.originalCredits }, catalog)
      if (match.status === 'name_match' || match.status === 'matched' && 'nameMismatchPending' in match && match.nameMismatchPending) {
        row.recognizedCourseId = match.course?.id ?? null; row.categoryId = match.course?.categoryId ?? ''
        row.recognizedCredits = match.course && row.outcome === 'passed' ? row.originalCredits : 0
        row.recognitionStatus = !match.course ? 'pending' : row.outcome === 'passed' ? 'recognized' : 'unspecified'
        row.transcriptMatch = match.status; row.codeMismatchPending = match.status === 'name_match'
        row.nameMismatchPending = 'nameMismatchPending' in match && match.nameMismatchPending
        row.candidateCourseIds = match.candidates.map(course => course.id)
        row.classificationReview = null; row.reason = match.notes.join('；'); row.transcriptNotes = match.notes
        plan.courses = plan.courses.filter(course => !course.importedExtra || course.code !== row.courseCode)
      }
    }
    if (row.recognizedCourseId === 'transcript:' + row.courseCode && assignableCategories(plan).some(category => category.id === row.categoryId) && !plan.courses.some(course => course.id === row.recognizedCourseId)) {
      plan.courses.push({ id: row.recognizedCourseId, code: row.courseCode, name: row.courseName, credits: row.originalCredits, creditsKnown: true, categoryId: row.categoryId, courseType: 'elective', groupId: null, suggestedSemester: '', importedExtra: true, sourceCourseCategory: row.sourceCourseCategory, courseNatureLabel: row.courseNature ?? '选修' })
    }
    if (row.recognitionStatus !== 'excluded' && !row.recognizedCourseId && !row.codeMismatchPending && !['manual', 'review'].includes(row.transcriptMatch ?? '')) {
      const target = categoryFor(row, plan)
      if (target) {
        const id = 'transcript:' + row.courseCode
        if (!plan.courses.some(course => course.id === id)) plan.courses.push({ id, code: row.courseCode, name: row.courseName, credits: row.originalCredits, creditsKnown: true, categoryId: target.category.id, courseType: 'elective', groupId: null, suggestedSemester: '', importedExtra: true, sourceCourseCategory: row.sourceCourseCategory, courseNatureLabel: row.courseNature ?? '选修' })
        row.recognizedCourseId = id; row.categoryId = target.category.id
        row.recognizedCredits = row.outcome === 'passed' ? row.originalCredits : 0
        row.recognitionStatus = row.outcome === 'passed' ? 'recognized' : 'unspecified'
        row.transcriptMatch = 'category'; row.classificationReview = target.review
        row.reason = '成绩单类别与课程归属对应：' + categoryOptionLabel(plan, target.category.id)
        row.transcriptNotes = [row.reason, ...(target.review ? [target.review] : [])]
      } else if (/通识.*选修|公选|个性化/.test(row.sourceCourseCategory ?? '')) {
        row.transcriptMatch = 'open_elective'
        row.transcriptNotes = ['开放选修课程：培养方案未列具体代码，尚无可确定的对应模块，请核对类别。']
        row.reason = row.transcriptNotes[0]!
      }
    }
    const course = plan.courses.find(course => course.id === row.recognizedCourseId)
    if (course) {
      row.categoryId = course.categoryId
      row.requirementGroupPath = categoryPath(plan, course.categoryId)
      const term = /^(\d{4}-\d{4}) 第([123])学期$/.exec(course.suggestedSemester)
      row.suggestedAcademicYear = term?.[1] ?? null; row.suggestedSemester = term ? Number(term[2]) : null
    } else { row.requirementGroupPath = []; row.suggestedAcademicYear = null; row.suggestedSemester = null }
    if (!row.candidateCourseIds?.length && !course) row.candidateCourseIds = catalog.filter(course => course.code === row.courseCode || normalized(course.name) === normalized(row.courseName)).map(course => course.id)
  }
  for (const course of plan.courses) {
    const history = attempts.filter(row => (row.recognizedCourseId === course.id || !row.recognizedCourseId && row.courseCode === course.code) && row.recognitionStatus !== 'excluded')
    course.recordKind = history.length ? 'course_summary' : 'catalog_only'
    course.requirementGroupPath = categoryPath(plan, course.categoryId)
    course.transcriptSummary = summarizeCourseHistory(history)
    if (course.importedExtra && history.length) course.credits = highestAttempt(history)?.originalCredits ?? course.credits
  }
}

export function inheritManualMappings(existing: CourseAttempt[], incoming: CourseAttempt[], plan: CurriculumPlan) {
  for (const row of incoming) {
    const previous = existing.find(item => item.courseCode === row.courseCode && item.transcriptMatch === 'manual')
    if (!previous || row.recognitionStatus === 'excluded' || row.transcriptMatch === 'manual') continue
    const course = plan.courses.find(course => course.id === previous.recognizedCourseId)
    row.recognizedCourseId = course?.id ?? null; row.categoryId = course?.categoryId ?? ''
    row.recognitionStatus = !course ? 'pending' : row.outcome === 'passed' ? 'recognized' : 'unspecified'
    row.recognizedCredits = course && row.outcome === 'passed' ? row.originalCredits : 0
    row.transcriptMatch = 'manual'; row.reason = previous.reason; row.transcriptNotes = previous.transcriptNotes
    row.codeMismatchPending = false
    row.nameMismatchPending = false
    row.classificationReview = null
  }
}

export function confirmCourseNameMatch(plan: CurriculumPlan, attempts: CourseAttempt[], code: string, targetId: string) {
  const rows = attempts.filter(row => row.courseCode === code && row.recognitionStatus !== 'excluded')
  const course = plan.courses.find(course => course.id === targetId && !course.importedExtra)
  if (!course || !rows.length || !rows.every(row => courseNameKey(row.courseName) === courseNameKey(course.name) || course.code?.trim().toUpperCase() === row.courseCode.trim().toUpperCase() && course.creditsKnown !== false && course.credits != null && Math.abs(row.originalCredits - course.credits) <= 0.001)) throw new Error('请选择名称相同，或课号和学分相同的培养方案课程')
  for (const row of rows) {
    row.recognizedCourseId = course.id; row.categoryId = course.categoryId
    row.recognitionStatus = row.outcome === 'passed' ? 'recognized' : 'unspecified'
    row.recognizedCredits = row.outcome === 'passed' ? row.originalCredits : 0
    row.transcriptMatch = 'manual'; row.codeMismatchPending = false; row.classificationReview = null
    row.nameMismatchPending = false
    row.reason = courseNameKey(row.courseName) === courseNameKey(course.name) ? '已确认同名课程对应：' + code + ' → ' + (course.code || '方案未提供课号') : '已确认同课号课程对应：' + row.courseName + ' → ' + course.name
    row.transcriptNotes = [row.reason]
  }
  plan.courses = plan.courses.filter(course => !course.importedExtra || course.code !== code)
  enrichImportedData(plan, attempts)
}

export function fieldCoverage(plan: CurriculumPlan, attempts: CourseAttempt[], student: StudentProfile | null) {
  const present = (test: (row: CourseAttempt) => boolean) => attempts.filter(test).length + ' / ' + attempts.length + ' 条'
  return [
    { field: '姓名、学号', origin: '成绩单', result: student?.studentNumber && !['-', '本机档案'].includes(student.studentNumber) ? '已读取；档案名称可自行修改' : '文件未提供或尚未读取' },
    { field: '学校、入学年级', origin: '学校可填写，入学年份取学号前两位', result: '学校：' + (student?.institution ?? '-') + '；入学年级：' + (student?.enrollmentYear ?? '-') },
    { field: '课程类别、课程归属', origin: '成绩单', result: present(row => Boolean(row.sourceCourseCategory || row.sourceCourseGroup)) + ' 已保留，可按明确模块归类' },
    { field: '教学班、成绩备注、学分绩点、考试性质', origin: '成绩单', result: '按原值保留；未提供的字段为 null' },
    { field: '审核类别路径', origin: '课程对应与分类关系', result: present(row => Boolean(row.requirementGroupPath.length)) + ' 已生成，其余待认定' },
    { field: '建议修读学年、学期', origin: '培养方案 + 入学年级', result: present(row => Boolean(row.suggestedAcademicYear)) + ' 已换算；未提供入学年级或学期时留空' },
    { field: '最高成绩、补考与重修成绩', origin: '逐次考试记录计算', result: '在课程汇总中分别取最高值，保留全部 ' + attempts.length + ' 条原始记录' },
    { field: '未修课程与课程统计', origin: '培养方案课程目录 + 成绩单', result: plan.courses.filter(course => course.recordKind === 'catalog_only').length + ' 门目录课程暂无对应成绩，不伪造考试记录' },
    { field: '在修课程、活动认定、学校替代认定结论', origin: '当前成绩单未提供', result: '需补录或人工确认，保持未知状态' },
    { field: '类别学分、缺口、规则状态、风险', origin: '本地审核计算', result: '随成绩、归类与方向选择重新计算，不沿用旧截图结论' },
  ]
}
