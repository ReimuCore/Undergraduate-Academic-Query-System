import type { CourseAttempt, CurriculumPlan, ScoreValue } from '@/types'
import type { PersonalRecord } from './imports/types'
import { matchPhysicalEducation } from './imports/physicalEducation.ts'

export interface TranscriptCourse { id: string; code: string | null; name: string; credits: number | null; creditsKnown?: boolean; categoryId: string; importedExtra?: boolean; courseType?: 'required' | 'elective' }
const codeKey = (value: string) => value.trim().toUpperCase()
export const courseNameKey = (value: string) => value.normalize('NFKC').replace(/[\s（）()]/g, '').toLowerCase()
const level = new Map([['优秀', 4], ['良好', 3], ['中等', 2], ['及格', 1], ['合格', 1], ['通过', 1], ['不及格', 0], ['不合格', 0], ['未通过', 0]])

export function gradeValue(value: string): ScoreValue {
  return /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value.trim() || null
}
export function gradeOutcome(value: ScoreValue): CourseAttempt['outcome'] {
  if (typeof value === 'number') return value >= 60 ? 'passed' : 'failed'
  if (value && level.has(value)) return level.get(value)! > 0 ? 'passed' : 'failed'
  if (['缺考', '旷考', '作弊', '违纪'].includes(value ?? '')) return 'failed'
  return 'pending_grade'
}

/** 缓考是未出分；正常的缓考考试已有数值成绩时，仍按实际成绩处理。 */
export function isDeferredAttempt(row: Pick<CourseAttempt, 'gradeDisplay' | 'maximumGrade' | 'gradeNote' | 'examType' | 'studyStatusSource' | 'transcriptFields'>) {
  const deferred = (value: string | null | undefined) => /^缓考(?:\([^)]*\))?$/.test((value ?? '').normalize('NFKC').replace(/\s/g, ''))
  const grade = gradeValue(row.gradeDisplay ?? (row.maximumGrade == null ? '' : String(row.maximumGrade)))
  if (typeof grade === 'string' && deferred(grade)) return true
  if (grade !== null && grade !== 0) return false
  if (deferred(row.gradeNote) || deferred(row.transcriptFields?.['成绩备注'])) return true
  return grade === null && (deferred(row.examType) || deferred(row.studyStatusSource))
}

export function normalizeDeferredAttempt(row: CourseAttempt) {
  if (row.recognitionStatus === 'excluded' || !isDeferredAttempt(row)) return
  row.grade = null; row.maximumGrade = null; row.gradePoint = null; row.weightedGradePoint = null
  row.outcome = 'in_progress'; row.recognizedCredits = 0
  if (row.recognitionStatus !== 'pending') row.recognitionStatus = 'unspecified'
}
export function matchTranscriptCourse(record: { code: string; name: string; credits: number }, courses: TranscriptCourse[]) {
  const catalog = courses.filter(course => !course.importedExtra)
  const sameCode = catalog.filter(course => course.code && codeKey(course.code) === codeKey(record.code))
  const candidates = catalog.filter(course => courseNameKey(course.name) === courseNameKey(record.name))
  const notes: string[] = []
  if (!sameCode.length) {
    if (candidates.length) {
      const course = candidates.length === 1 ? candidates[0]! : null
      notes.push(course ? '同名课程自动对应：' + record.code + ' → ' + (course.code || '方案未提供课号') + '，课号差异待确认' : '存在多个同名方案条目，请选择对应课号后确认')
      if (course?.creditsKnown !== false && course?.credits != null && Math.abs(record.credits - course.credits) > 0.001) notes.push('成绩单 ' + record.credits + ' 学分，方案 ' + course.credits + ' 学分；保留成绩单原值')
      return { status: 'name_match' as const, course, candidates, notes }
    }
    notes.push('方案外课程：培养方案中未找到该课程代码')
    return { status: 'outside_plan' as const, course: null, candidates, notes }
  }
  if (sameCode.length > 1) notes.push('同一课程代码对应多个方案条目，需要确认')
  const course = sameCode[0]!
  const nameDifferent = courseNameKey(course.name) !== courseNameKey(record.name)
  if (nameDifferent) notes.push('课程名称不同：' + record.name + ' → ' + course.name)
  if (course.creditsKnown !== false && course.credits != null && Math.abs(record.credits - course.credits) > 0.001) notes.push('成绩单 ' + record.credits + ' 学分与方案 ' + course.credits + ' 学分不一致')
  const nameMismatchPending = sameCode.length === 1 && nameDifferent && course.creditsKnown !== false && course.credits != null && Math.abs(record.credits - course.credits) <= 0.001
  return { status: notes.length && !nameMismatchPending ? 'review' as const : 'matched' as const, course, candidates: sameCode, notes, nameMismatchPending }
}

export function createTranscriptAttempts(records: PersonalRecord[], courses: TranscriptCourse[], source: string): CourseAttempt[] {
  const attempts: CourseAttempt[] = records.map(record => {
    const grade = gradeValue(record.grade), outcome = gradeOutcome(grade)
    const match = matchTranscriptCourse(record, courses), target = ['matched', 'name_match'].includes(match.status) ? match.course : null
    const year = /^(20\d{2})(?:\s*[-–—/至]\s*(20\d{2}))?(?:学年)?$/.exec(record.academicYear.trim())
    const start = year ? Number(year[1]) : null
    const gradeAcademicYear = start != null && (!year?.[2] || Number(year[2]) === start + 1) ? start + '-' + (start + 1) : null
    const term = /^第?([123])(?:学期)?$/.exec(record.term.trim())
    const gradeSemester = term ? Number(term[1]) : null
    return {
      id: record.id, sourceRecordId: record.id, courseCode: record.code, courseName: record.name, originalCredits: record.credits,
      semester: gradeAcademicYear && gradeSemester ? gradeAcademicYear + ' 第' + gradeSemester + '学期' : [record.academicYear, record.term].filter(Boolean).join(' ') || '时间待核实',
      gradeDisplay: record.grade, grade, maximumGrade: grade, makeupGrade: null, retakeGrade: null,
      gradePoint: record.gradePoint ?? null, outcome: record.invalid ? 'pending_grade' : outcome,
      recognitionStatus: record.invalid ? 'excluded' : !target ? 'pending' : outcome === 'passed' ? 'recognized' : 'unspecified',
      recognizedCourseId: target?.id ?? null, recognizedCredits: !record.invalid && target && outcome === 'passed' ? record.credits : 0,
      reason: record.invalid ? '原成绩单标记为作废或删除' : match.notes.length ? match.notes.join('；') : '课程代码相同',
      categoryId: target?.categoryId ?? '', source, gradeAcademicYear, gradeSemester,
      suggestedAcademicYear: null, suggestedSemester: null, sourceCourseCategory: record.sourceCategory || null,
      courseNature: record.courseNature || null, studyStatusSource: record.examType || null, requirementGroupPath: [],
      transcriptMatch: match.status, transcriptNotes: match.notes, transcriptFields: record.rawFields,
      sourceCourseGroup: record.courseGroup || null, examType: record.examType || null,
      weightedGradePoint: record.weightedGradePoint ?? null, gradeNote: record.gradeNote || null, teachingClass: record.teachingClass || null,
      candidateCourseIds: match.candidates.map(course => course.id),
      codeMismatchPending: !record.invalid && match.status === 'name_match',
      nameMismatchPending: !record.invalid && 'nameMismatchPending' in match && match.nameMismatchPending,
    }
  })
  for (const row of attempts) normalizeDeferredAttempt(row)
  matchPhysicalEducation(attempts, courses)
  return attempts
}

function comparable(left: CourseAttempt, right: CourseAttempt): number | null {
  const a = left.maximumGrade, b = right.maximumGrade
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (a === b) return 0
  // 等级成绩不凭空换算成百分制，混合计分时只使用教务导出的绩点比较。
  if (left.gradePoint != null && right.gradePoint != null) return left.gradePoint - right.gradePoint
  if (typeof a === 'string' && typeof b === 'string' && level.has(a) && level.has(b)) return level.get(a)! - level.get(b)!
  if (left.outcome === 'passed' && right.outcome === 'failed') return 1
  if (left.outcome === 'failed' && right.outcome === 'passed') return -1
  return null
}
function completed(row: CourseAttempt) { return row.outcome === 'passed' || row.outcome === 'failed' }
export function highestAttempt(rows: CourseAttempt[]): CourseAttempt | undefined {
  const valid = rows.filter(row => row.recognitionStatus !== 'excluded')
  const finalized = valid.filter(completed)
  return (finalized.length ? finalized : valid).reduce<CourseAttempt | undefined>((best, row) => {
    if (!best) return row
    const difference = comparable(row, best)
    if (difference != null && difference !== 0) return difference > 0 ? row : best
    if (difference === null) return best
    return row.semester.localeCompare(best.semester) > 0 ? row : best
  }, undefined)
}
export function attemptCourseKey(row: CourseAttempt) { return row.recognizedCourseId ? 'plan:' + row.recognizedCourseId : 'code:' + codeKey(row.courseCode) }
export function groupAttempts(rows: CourseAttempt[], key = attemptCourseKey) {
  const groups = new Map<string, CourseAttempt[]>()
  for (const row of rows) { const id = key(row), group = groups.get(id) ?? []; group.push(row); groups.set(id, group) }
  return [...groups.values()].map(attempts => {
    const best = highestAttempt(attempts)
    const finalized = attempts.filter(row => row.recognitionStatus !== 'excluded' && completed(row))
    const comparisonPending = finalized.some(row => best && comparable(row, best) === null)
    return { attempts, best, comparisonPending }
  })
}

/** 未通过课程清单按已对应课程合并；同课存在有效通过记录时，不再列入。 */
export function failedCourseAttempts(attempts: CourseAttempt[]): CourseAttempt[] {
  return groupAttempts(attempts).flatMap(group => {
    const valid = group.attempts.filter(row => row.recognitionStatus !== 'excluded' && !isDeferredAttempt(row))
    if (valid.some(row => row.outcome === 'passed')) return []
    const best = highestAttempt(valid.filter(row => row.outcome === 'failed'))
    return best ? [best] : []
  })
}

/** 每次考试保留原值，最高成绩、补考和重修成绩另在课程汇总中派生。 */
export function summarizeCourseHistory(rows: CourseAttempt[]) {
  const best = highestAttempt(rows)
  const comparisonPending = groupAttempts(rows, () => 'course')[0]?.comparisonPending ?? false
  const byExam = (pattern: RegExp) => highestAttempt(rows.filter(row => pattern.test(row.examType ?? row.studyStatusSource ?? '')))?.maximumGrade ?? null
  return {
    recordCount: rows.length, bestAttemptId: comparisonPending ? null : best?.id ?? null,
    maximumGrade: comparisonPending ? null : best?.maximumGrade ?? null,
    makeupGrade: byExam(/补考/), retakeGrade: byExam(/重修/), gradePoint: comparisonPending ? null : best?.gradePoint ?? null,
    gradeAcademicYear: best?.gradeAcademicYear ?? null, gradeSemester: best?.gradeSemester ?? null,
  }
}
const round = (value: number) => Math.round(value * 100) / 100
/** 总课的完成结果只在计算时派生；原始成绩单不增加合成考试，不假设总评公式。 */
export function effectiveCourseAttempts(attempts: CourseAttempt[], plan?: CurriculumPlan): CourseAttempt[] {
  const finalized = attempts.filter(row => row.recognitionStatus !== 'excluded' && completed(row) && !isDeferredAttempt(row))
  const finalizedCodes = new Set(finalized.map(row => codeKey(row.courseCode)))
  const finalizedCourses = new Set(finalized.flatMap(row => row.recognizedCourseId ? [row.recognizedCourseId] : []))
  // 原始记录保留；同课已有实际成绩时，旧缓考不再使审核处于未出分状态。
  attempts = attempts.filter(row => !isDeferredAttempt(row) || !finalizedCodes.has(codeKey(row.courseCode)) && !(row.recognizedCourseId && finalizedCourses.has(row.recognizedCourseId)))
  if (!plan?.courses.some(course => course.completionChildIds?.length)) return attempts
  const raw = attempts.filter(row => !row.derivedFromCourseIds?.length)
  const result = [...raw]
  for (const course of plan.courses.filter(course => course.completionChildIds?.length)) {
    const ids = course.completionChildIds!
    const groups = new Map(groupAttempts(raw.filter(row => row.recognizedCourseId && ids.includes(row.recognizedCourseId))).map(group => [group.best?.recognizedCourseId, group]))
    const passed = ids.map(id => {
      const group = groups.get(id)
      return group && !group.comparisonPending && group.best?.outcome === 'passed' && group.best.recognitionStatus === 'recognized' ? group.best : null
    })
    const complete = passed.every(Boolean)
    const official = groupAttempts(raw.filter(row => row.recognizedCourseId === course.id))[0]
    for (let index = 0; index < result.length; index++) {
      const row = result[index]!
      if (row.recognizedCourseId && ids.includes(row.recognizedCourseId)) result[index] = { ...row, recognizedCredits: 0 }
      if (row.recognizedCourseId === course.id && row.recognitionStatus !== 'excluded') result[index] = {
        ...row, recognizedCredits: complete && row.outcome === 'passed' ? course.credits : 0,
        recognitionStatus: complete ? row.recognitionStatus : 'pending',
      }
    }
    // 教务已有可用的总评时沿用；总评矛盾或人工留为待确认时，不凭分项覆盖。
    if (!complete || official?.best || course.creditsKnown === false) continue
    const sample = passed[0]!, dated = passed.filter(row => row?.gradeAcademicYear && row.gradeSemester)
    const last = dated.length === passed.length ? dated.reduce((a, b) => a!.semester.localeCompare(b!.semester) >= 0 ? a : b)! : null
    result.push({
      ...sample, id: 'derived:completion:' + course.id, sourceRecordId: undefined, courseCode: course.code, courseName: course.name,
      originalCredits: course.credits, recognizedCourseId: course.id, recognizedCredits: course.credits, categoryId: course.categoryId,
      grade: null, maximumGrade: null, gradeDisplay: '通过', gradePoint: null, weightedGradePoint: null, makeupGrade: null, retakeGrade: null,
      outcome: 'passed', recognitionStatus: 'recognized', transcriptMatch: 'component', codeMismatchPending: false,
      gradeAcademicYear: last?.gradeAcademicYear ?? null, gradeSemester: last?.gradeSemester ?? null,
      semester: last?.semester ?? '完成学期待确认', transcriptFields: undefined, examType: null, studyStatusSource: null,
      reason: '全部 ' + ids.length + ' 项必修已通过；总评成绩由教务提供', transcriptNotes: [],
      derivedFromCourseIds: [...ids], candidateCourseIds: [course.id], source: '必修分项完成情况',
    })
  }
  return result
}

export function summarizeTranscript(attempts: CourseAttempt[], plan?: CurriculumPlan) {
  const groups = groupAttempts(attempts)
  const components = new Set(plan?.courses.filter(course => course.completionParentId).map(course => course.id) ?? [])
  const aggregates = new Set(plan?.courses.filter(course => course.completionChildIds?.length).map(course => course.id) ?? [])
  const effective = groupAttempts(effectiveCourseAttempts(attempts, plan).filter(row => !row.recognizedCourseId || !components.has(row.recognizedCourseId) && (!aggregates.has(row.recognizedCourseId) || row.recognitionStatus === 'recognized')))
  const rows = effective.filter(group => !group.comparisonPending).flatMap(group => group.best && completed(group.best) ? [group.best] : [])
  const passed = rows.filter(row => row.outcome === 'passed')
  const eligible = rows.filter(row => row.originalCredits > 0)
  const missingGpa = eligible.filter(row => row.gradePoint == null).length
  const gpaCredits = eligible.filter(row => row.gradePoint != null).reduce((sum, row) => sum + row.originalCredits, 0)
  const gpaTotal = eligible.reduce((sum, row) => sum + row.originalCredits * (row.gradePoint ?? 0), 0)
  const numericPassed = passed.filter(row => typeof row.maximumGrade === 'number' && row.originalCredits > 0)
  const averageCredits = numericPassed.reduce((sum, row) => sum + row.originalCredits, 0)
  const averageTotal = numericPassed.reduce((sum, row) => sum + row.originalCredits * (row.maximumGrade as number), 0)
  return {
    recordCount: attempts.length, courseCount: groups.length, repeatCourseCount: groups.filter(group => group.attempts.length > 1).length,
    invalidCount: attempts.filter(row => row.recognitionStatus === 'excluded').length,
    comparisonPendingCount: groups.filter(group => group.comparisonPending).length,
    earnedCredits: round(passed.reduce((sum, row) => sum + row.originalCredits, 0)),
    gpa: !missingGpa && gpaCredits > 0 && !groups.some(group => group.comparisonPending) ? round(gpaTotal / gpaCredits) : null,
    missingGpaCount: missingGpa, gpaCredits: round(gpaCredits),
    passedAverage: averageCredits > 0 ? round(averageTotal / averageCredits) : null,
    passedAverageCredits: round(averageCredits), passedAverageTotal: round(averageTotal), passedAverageCount: numericPassed.length,
  }
}
