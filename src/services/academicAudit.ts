import type { CourseAttempt, CourseCategory, CurriculumPlan, ScoreValue } from '@/types'
import { planNodeKind } from '@/utils/curriculumPlan'

export const CURRENT_ACADEMIC_YEAR = '2026-2027'

export type AuditStudyStatus = 'passed' | 'failed' | 'not_taken' | 'studying'

export interface AuditCourseRecord {
  id: string
  courseCode: string
  courseName: string
  credits: number
  requirementGroupId: string
  courseNature: string | null
  studyStatus: AuditStudyStatus
  suggestedAcademicYear: string | null
  suggestedSemester: number | null
  maximumGrade: ScoreValue
}

interface AuditGroup {
  id: string
  name: string
  parentId: string | null
  requiredCredits: number | null
  childOperator: 'AND' | 'OR' | null
  childIds: string[]
  courseRowIds: string[]
  nodeKind: string
}

export interface AuditUnit {
  id: string
  name: string
  kind: 'mandatory' | 'quota' | 'alternative'
  target: number
  earned: number
  missing: number
}

export interface AcademicAudit {
  currentAcademicYear: string
  stage: {
    target: number
    earned: number
    missing: number
    ratio: number | null
    risk: { label: string; color: string }
  }
  units: AuditUnit[]
  backlog: AuditCourseRecord[]
  studying: AuditCourseRecord[]
  quotas: AuditUnit[]
  graduation: {
    required: number
    earned: number
    missing: number
    classifications: Array<{
      id: string
      name: string
      required: number | null
      earned: number
      missing: number
      note: string
      met: boolean
    }>
  }
  breakdown: { backlogCredits: number; studyingCredits: number; quotaMissing: number }
}

const QUOTA_ROOTS = new Set(['professional_elective', 'general_elective', 'personalized'])
const CLASSIFICATION_IDS = ['common', 'disciplinary', 'professional_core', 'professional_elective', 'general_elective', 'personalized', 'practical']

export function academicYearStart(value: string | null | undefined) {
  const match = /^(\d{4})-(\d{4})$/.exec(value ?? '')
  if (!match) return null
  const start = Number(match[1])
  return Number(match[2]) === start + 1 ? start : null
}

function hasPassedCourse(record: AuditCourseRecord) {
  if (record.studyStatus !== 'passed') return false
  if (typeof record.maximumGrade === 'number') return record.maximumGrade >= 60
  return record.maximumGrade !== '不及格'
}

export function academicRiskState(ratio: number | null) {
  if (ratio == null) return { label: '暂无往年目标', color: 'var(--au-muted)' }
  const t = Math.max(0, Math.min(1, (ratio - 60) / 35))
  const color = t < 4 / 7
    ? `color-mix(in srgb, var(--au-risk60) ${100 * (1 - t * 7 / 4)}%, var(--au-risk80))`
    : `color-mix(in srgb, var(--au-risk80) ${100 * (1 - (t - 4 / 7) * 7 / 3)}%, var(--au-risk95))`
  const label = ratio >= 95 ? '进度较稳' : ratio <= 60 ? '建议进度偏低' : '存在进度缺口'
  return { label, color }
}

function sum(list: number[]) {
  return list.reduce((total, value) => total + value, 0)
}

function parseSuggestedTerm(value: string | null | undefined) {
  const match = /^(\d{4}-\d{4}) 第(\d+)学期$/.exec(value ?? '')
  if (!match) return { year: null, semester: null }
  return { year: match[1] ?? null, semester: Number(match[2]) }
}

function attemptStatus(attempt: CourseAttempt): AuditStudyStatus {
  if (attempt.outcome === 'passed') return 'passed'
  if (attempt.outcome === 'failed') return 'failed'
  if (attempt.studyStatusSource === '未修') return 'not_taken'
  return 'studying'
}

function planStatus(value: string | null | undefined): AuditStudyStatus {
  if (value === 'passed' || value === 'failed' || value === 'not_taken' || value === 'studying') return value
  return 'not_taken'
}

function buildGroups(categories: CourseCategory[], courses: CurriculumPlan['courses']): AuditGroup[] {
  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    parentId: category.parentId,
    requiredCredits: category.requiredCredits,
    childOperator: category.childOperator ?? null,
    childIds: categories.filter((item) => item.parentId === category.id).map((item) => item.id),
    courseRowIds: courses.filter((course) => course.categoryId === category.id).map((course) => course.id),
    nodeKind: planNodeKind(category),
  }))
}

function buildRecords(plan: CurriculumPlan, attempts: CourseAttempt[]): AuditCourseRecord[] {
  const byId = new Map(attempts.map((attempt) => [attempt.id, attempt]))
  const byCode = new Map<string, CourseAttempt[]>()
  for (const attempt of attempts) {
    const list = byCode.get(attempt.courseCode) ?? []
    list.push(attempt)
    byCode.set(attempt.courseCode, list)
  }
  return plan.courses.map((course) => {
    const attempt = byId.get(course.id) ?? byCode.get(course.code)?.at(-1)
    const parsed = parseSuggestedTerm(course.suggestedSemester)
    return {
      id: course.id,
      courseCode: course.code,
      courseName: course.name,
      credits: course.credits,
      requirementGroupId: course.categoryId,
      courseNature: course.courseNatureLabel ?? (course.courseType === 'required' ? '必修' : '选修'),
      studyStatus: attempt ? attemptStatus(attempt) : planStatus(course.studyStatus),
      suggestedAcademicYear: attempt?.suggestedAcademicYear ?? parsed.year,
      suggestedSemester: attempt?.suggestedSemester ?? parsed.semester,
      maximumGrade: attempt?.maximumGrade ?? null,
    }
  })
}

export function calculateAcademicAudit(plan: CurriculumPlan, attempts: CourseAttempt[], currentAcademicYear = CURRENT_ACADEMIC_YEAR): AcademicAudit {
  const cutoff = academicYearStart(currentAcademicYear)
  if (cutoff == null) throw new Error('当前学年格式应为2026-2027。')
  const groups = buildGroups(plan.categories, plan.courses)
  const records = buildRecords(plan, attempts)
  const groupById = new Map(groups.map((group) => [group.id, group]))
  const recordById = new Map(records.map((record) => [record.id, record]))
  const mandatoryDue = new Map<string, AuditCourseRecord>()
  const rawMemo = new Map<string, number>()
  const rootId = groupById.has('major') ? 'major' : (groups[0]?.id ?? 'major')

  const directRows = (group: AuditGroup) => group.courseRowIds.map((id) => recordById.get(id)).filter((row) => row != null)
  const isPast = (record: AuditCourseRecord) => {
    const year = academicYearStart(record.suggestedAcademicYear)
    return year != null && year < cutoff
  }
  const hasQuotaAncestor = (group: AuditGroup) => {
    let node: AuditGroup | undefined = group
    while (node) {
      if (QUOTA_ROOTS.has(node.id)) return true
      node = node.parentId ? groupById.get(node.parentId) : undefined
    }
    return false
  }
  const rawEarned = (id: string): number => {
    const cached = rawMemo.get(id)
    if (cached != null) return cached
    const group = groupById.get(id)
    if (!group || group.nodeKind === 'information' || group.nodeKind === 'course_collection') return 0
    const children = group.childIds.filter((childId) => groupById.has(childId))
    const own = sum(directRows(group).map((row) => (hasPassedCourse(row) ? row.credits : 0)))
    const childValues = children.map(rawEarned)
    const value = own + (group.childOperator === 'OR' ? Math.max(0, ...childValues) : sum(childValues))
    rawMemo.set(id, value)
    return value
  }

  interface StagePart {
    target: number
    earned: number
    units: Array<Omit<AuditUnit, 'missing'>>
  }

  const evaluate = (id: string): StagePart => {
    const group = groupById.get(id)
    if (!group || group.nodeKind === 'information' || group.nodeKind === 'course_collection') return { target: 0, earned: 0, units: [] }
    const children = group.childIds.filter((childId) => groupById.has(childId))
    if (children.length > 0) {
      const results = children.map(evaluate)
      if (group.childOperator === 'OR') {
        const first = results[0]?.target ?? 0
        if (!results.every((result) => Math.abs(result.target - first) < 1e-8)) return { target: 0, earned: 0, units: [] }
        const earned = Math.min(first, Math.max(0, ...results.map((result) => result.earned)))
        return { target: first, earned, units: first > 0 ? [{ id: group.id, name: group.name, kind: 'alternative', target: first, earned }] : [] }
      }
      return {
        target: sum(results.map((result) => result.target)),
        earned: sum(results.map((result) => result.earned)),
        units: results.flatMap((result) => result.units),
      }
    }
    const rows = directRows(group)
    const due = rows.filter(isPast)
    const quota = hasQuotaAncestor(group) || rows.some((row) => row.courseNature !== '必修')
    if (quota) {
      const target = Math.min(Math.max(0, Number(group.requiredCredits) || 0), sum(due.map((row) => row.credits)))
      const earned = Math.min(target, sum(rows.map((row) => (hasPassedCourse(row) ? row.credits : 0))))
      return { target, earned, units: target > 0 ? [{ id: group.id, name: group.name, kind: 'quota', target, earned }] : [] }
    }
    for (const row of due) mandatoryDue.set(row.id, row)
    const target = sum(due.map((row) => row.credits))
    const earned = sum(due.map((row) => (hasPassedCourse(row) ? row.credits : 0)))
    return { target, earned, units: target > 0 ? [{ id: group.id, name: group.name, kind: 'mandatory', target, earned }] : [] }
  }

  const stage = evaluate(rootId)
  const dueRows = [...mandatoryDue.values()]
  const backlog = dueRows
    .filter((row) => !hasPassedCourse(row) && row.studyStatus !== 'studying')
    .sort((left, right) => (
      (academicYearStart(left.suggestedAcademicYear) ?? 0) - (academicYearStart(right.suggestedAcademicYear) ?? 0)
      || (left.suggestedSemester ?? 0) - (right.suggestedSemester ?? 0)
      || left.courseCode.localeCompare(right.courseCode)
    ))
  const studying = dueRows.filter((row) => row.studyStatus === 'studying')
  const quotas = stage.units
    .filter((unit) => unit.kind !== 'mandatory')
    .map((unit) => ({ ...unit, missing: Math.max(0, unit.target - unit.earned) }))
  const required = plan.totalRequiredCredits || 0
  const earned = rawEarned(rootId)
  const ratio = stage.target > 0 ? Math.min(100, (100 * earned) / stage.target) : null
  const classifications = CLASSIFICATION_IDS.flatMap((id) => {
    const group = groupById.get(id)
    if (!group) return []
    const earnedCredits = rawEarned(id)
    const creditMet = earnedCredits >= (group.requiredCredits || 0)
    const historiesOpen = id === 'general_elective' && rawEarned('five_histories') < 1
    const note = !creditMet || historiesOpen ? (creditMet ? '未修' : '学分未满') : '学分满足'
    return [{
      id,
      name: group.name,
      required: group.requiredCredits,
      earned: earnedCredits,
      missing: Math.max(0, (group.requiredCredits || 0) - earnedCredits),
      note,
      met: creditMet && !historiesOpen,
    }]
  })
  return {
    currentAcademicYear,
    stage: {
      target: stage.target,
      earned,
      missing: Math.max(0, stage.target - earned),
      ratio,
      risk: academicRiskState(ratio),
    },
    units: stage.units.map((unit) => ({ ...unit, missing: Math.max(0, unit.target - unit.earned) })),
    backlog,
    studying,
    quotas,
    graduation: {
      required,
      earned,
      missing: Math.max(0, required - earned),
      classifications,
    },
    breakdown: {
      backlogCredits: sum(backlog.map((row) => row.credits)),
      studyingCredits: sum(studying.map((row) => row.credits)),
      quotaMissing: sum(quotas.map((unit) => unit.missing)),
    },
  }
}

export function auditCourseRecords(plan: CurriculumPlan, attempts: CourseAttempt[]) {
  return buildRecords(plan, attempts)
}

export function descendantRecords(plan: CurriculumPlan, attempts: CourseAttempt[], groupId: string) {
  const records = buildRecords(plan, attempts)
  const categories = plan.categories
  const ids = new Set<string>()
  const walk = (id: string) => {
    for (const course of plan.courses) {
      if (course.categoryId === id) ids.add(course.id)
    }
    for (const child of categories) {
      if (child.parentId === id) walk(child.id)
    }
  }
  walk(groupId)
  return records.filter((record) => ids.has(record.id))
}
