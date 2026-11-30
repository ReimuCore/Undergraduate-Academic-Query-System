import type { AttemptInput, CourseAttempt, CurriculumPlan } from '@/types'
import { createId } from '@/utils/id'
import { validateAttempt } from '@/utils/validate'
import { markRecordsChanged, updateState } from './repository'
import { wait } from './wait'
import { isImportedPlan } from './imports/personalState'
import { enrichImportedData, inheritManualMappings } from './imports/classification'


export async function createAttempt(input: AttemptInput) {
  await wait(220)
  return updateState((state) => {
    const plan = selectedPlan(state.plans, state.student.selectedPlanId)
    const errors = validateAttempt(input, plan)
    if (errors.length > 0) throw new Error(errors.join('；'))
    state.attempts.push(normalizeAttempt(input, createId('att'), plan))
    reflectCourseStatus(plan, input)
    markRecordsChanged(state)
  })
}

export async function updateAttempt(id: string, input: AttemptInput) {
  await wait(220)
  return updateState((state) => {
    const index = state.attempts.findIndex((attempt) => attempt.id === id)
    if (index < 0) throw new Error('找不到这条修读记录')
    const plan = selectedPlan(state.plans, state.student.selectedPlanId)
    const errors = validateAttempt(input, plan)
    if (errors.length > 0) throw new Error(errors.join('；'))
    state.attempts[index] = normalizeAttempt({ ...state.attempts[index]!, ...input }, id, plan)
    reflectCourseStatus(plan, input)
    markRecordsChanged(state)
  })
}

export async function markCourseNotTaken(courseCode: string) {
  await wait(180)
  return updateState((state) => {
    const plan = selectedPlan(state.plans, state.student.selectedPlanId)
    const course = plan?.courses.find((item) => item.code === courseCode.trim())
    if (!course) throw new Error('找不到这门课程')
    course.studyStatus = 'not_taken'
    const imported = isImportedPlan(plan)
    state.attempts = state.attempts.filter((attempt) => attempt.id !== course.id && attempt.courseCode !== course.code
      && !(imported && attempt.recognizedCourseId === course.id))
    markRecordsChanged(state)
  })
}

export async function deleteAttempt(id: string) {
  await wait(180)
  return updateState((state) => {
    const next = state.attempts.filter((attempt) => attempt.id !== id)
    if (next.length === state.attempts.length) throw new Error('找不到这条修读记录')
    state.attempts = next
    markRecordsChanged(state)
  })
}

/** 有原始记录标识时按标识更新；旧记录回退到课程、学期、结果匹配。 */
export async function importAttempts(rows: CourseAttempt[]) {
  await wait(320)
  let imported = 0
  let replaced = 0
  const state = updateState((draft) => {
    const plan = selectedPlan(draft.plans, draft.student.selectedPlanId)
    if (plan) { inheritManualMappings(draft.attempts, rows, plan); enrichImportedData(plan, rows) }
    for (const row of rows) {
      const errors = validateAttempt(row, plan)
      if (errors.length > 0) throw new Error(`“${row.courseName || row.courseCode || '未命名课程'}”未通过校验：${errors.join('；')}`)
    }
    const incoming = collapseRows(rows, plan)
    const next = [...draft.attempts]
    for (const row of incoming) {
      const byId = next.findIndex((attempt) => attempt.id === row.id)
      if (byId >= 0) {
        next[byId] = row
        replaced += 1
        continue
      }
      const byKey = next.findIndex((attempt) => sameAttemptKey(attempt, row))
      if (byKey >= 0) {
        next[byKey] = { ...row, id: next[byKey]!.id }
        replaced += 1
        continue
      }
      next.push(row)
      imported += 1
    }
    draft.attempts = next
    markRecordsChanged(draft)
  })
  return { state, imported, replaced }
}

function reflectCourseStatus(plan: CurriculumPlan | null, input: AttemptInput) {
  const course = plan?.courses.find((item) => item.code === input.courseCode.trim())
  if (!course) return
  if (input.outcome === 'passed') course.studyStatus = 'passed'
  else if (input.outcome === 'failed') course.studyStatus = 'failed'
  else if (input.studyStatusSource === '未修') course.studyStatus = 'not_taken'
  else course.studyStatus = 'studying'
}

function selectedPlan(plans: CurriculumPlan[], planId: string) {
  return plans.find((plan) => plan.id === planId) ?? null
}

function sameAttemptKey(left: CourseAttempt, right: CourseAttempt) {
  if (left.sourceRecordId || right.sourceRecordId) return Boolean(left.sourceRecordId && left.sourceRecordId === right.sourceRecordId)
  return left.courseCode === right.courseCode && left.semester === right.semester && left.outcome === right.outcome
}

function collapseRows(rows: CourseAttempt[], plan: CurriculumPlan | null) {
  const collapsed: CourseAttempt[] = []
  for (const row of rows) {
    const normalized = normalizeAttempt(row, row.id || createId('att'), plan)
    const index = collapsed.findIndex((item) => item.id === normalized.id || sameAttemptKey(item, normalized))
    if (index >= 0) {
      const current = collapsed[index]!
      collapsed[index] = { ...normalized, id: current.id === normalized.id ? normalized.id : current.id }
    } else {
      collapsed.push(normalized)
    }
  }
  return collapsed
}

function normalizeAttempt(input: AttemptInput, id: string, plan: CurriculumPlan | null): CourseAttempt {
  const recognized = input.recognitionStatus === 'recognized'
  let categoryId = input.categoryId
  if (recognized && input.recognizedCourseId) {
    const course = plan?.courses.find((item) => item.id === input.recognizedCourseId)
    if (course) categoryId = course.categoryId
  }
  return {
    id,
    courseCode: input.courseCode.trim(),
    courseName: input.courseName.trim(),
    originalCredits: Number(input.originalCredits),
    semester: input.semester.trim(),
    gradeDisplay: input.gradeDisplay.trim(),
    outcome: input.outcome,
    recognitionStatus: input.recognitionStatus,
    recognizedCourseId: input.recognizedCourseId,
    // 只有已认定记录保留认定学分，避免待确认学分混入统计。
    recognizedCredits: recognized ? Number(input.recognizedCredits) : 0,
    reason: input.reason.trim(),
    source: input.source.trim() || '手动录入',
    categoryId,
    maximumGrade: input.maximumGrade ?? null,
    grade: input.grade ?? null,
    makeupGrade: input.makeupGrade ?? null,
    retakeGrade: input.retakeGrade ?? null,
    gradePoint: input.gradePoint ?? null,
    gradeAcademicYear: input.gradeAcademicYear ?? null,
    gradeSemester: input.gradeSemester ?? null,
    suggestedAcademicYear: input.suggestedAcademicYear ?? null,
    suggestedSemester: input.suggestedSemester ?? null,
    sourceCourseCategory: input.sourceCourseCategory ?? null,
    courseNature: input.courseNature ?? null,
    studyStatusSource: input.studyStatusSource ?? null,
    requirementGroupPath: input.requirementGroupPath ?? [],
    sourceRecordId: input.sourceRecordId,
    transcriptMatch: input.transcriptMatch,
    codeMismatchPending: input.codeMismatchPending ?? false,
    nameMismatchPending: input.nameMismatchPending ?? false,
    transcriptNotes: input.transcriptNotes,
    transcriptFields: input.transcriptFields,
    sourceCourseGroup: input.sourceCourseGroup ?? null, examType: input.examType ?? null,
    weightedGradePoint: input.weightedGradePoint ?? null, gradeNote: input.gradeNote ?? null, teachingClass: input.teachingClass ?? null,
    candidateCourseIds: input.candidateCourseIds, classificationReview: input.classificationReview ?? null,
  }
}
