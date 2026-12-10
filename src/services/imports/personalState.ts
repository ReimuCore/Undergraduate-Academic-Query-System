import { SCHEMA_VERSION } from '@/types'
import type { AppState, CourseAttempt, CurriculumPlan } from '@/types'
import { formatNow } from '@/utils/format'
import { createId } from '@/utils/id'
import { cloneData } from '@/utils/clone'
import { createTranscriptAttempts, highestAttempt } from '../transcript'
import type { PersonalRecord } from './types'
import { assignableCategories, categoryPath, enrichImportedData, IMPORT_REVISION, inferStudentIdentity, inheritManualMappings } from './classification'

export function isImportedPlan(plan: CurriculumPlan | null | undefined) {
  return plan?.sources.some((source) => !source.isDemo) ?? false
}

export function createTranscriptState(selectedPlan: CurriculumPlan, records: PersonalRecord[], source: string, name: string, enrollmentYear: number | null, previousAttempts: CourseAttempt[] = []): AppState {
  const plan = cloneData(selectedPlan)
  plan.id = createId('plan')
  plan.courses = plan.courses.filter(course => !course.importedExtra)
  plan.sources = plan.sources.filter(source => source.id !== 'transcript-import')
  plan.sources.push({ id: 'transcript-import', fileName: source, location: '教务成绩单', excerpt: '', isDemo: false })
  const state: AppState = {
    schemaVersion: SCHEMA_VERSION, importRevision: IMPORT_REVISION,
    student: {
      id: createId('student'), name: name.trim() || '我的学业档案', studentNumber: '本机档案', institution: '未提供',
      major: plan.major, enrollmentYear, selectedPlanId: plan.id, gpa: null,
    },
    plans: [plan], attempts: createTranscriptAttempts(records, plan.courses, source),
    recordsUpdatedAt: formatNow(), recordsVersion: 1, report: null,
  }
  const previousStudent = inferStudentIdentity(previousAttempts).studentNumber
  const incomingStudent = inferStudentIdentity(state.attempts).studentNumber
  if (previousStudent && incomingStudent && previousStudent === incomingStudent) {
    inheritManualMappings(previousAttempts, state.attempts, selectedPlan)
  }
  enrichImportedData(plan, state.attempts, state.student)
  return state
}

export function assignCourse(state: AppState, code: string, targetId: string, categoryId: string, reason = '用户核对课程对应') {
  const plan = state.plans.find((item) => item.id === state.student.selectedPlanId)
  if (!plan) throw new Error('当前档案没有培养方案')
  const records = state.attempts.filter((item) => item.courseCode === code && item.recognitionStatus !== 'excluded')
  if (!records.length) throw new Error('找不到可认定的课程记录')
  let target = plan.courses.find((item) => item.id === targetId && !item.importedExtra)
  if (targetId && !target) throw new Error('找不到对应的培养方案课程')
  if (categoryId && !assignableCategories(plan).some((item) => item.id === categoryId)) throw new Error('找不到计入类别')

  const extraId = 'transcript:' + code
  plan.courses = plan.courses.filter((course) => !course.importedExtra || course.id !== extraId)
  if (!target && categoryId) {
    target = {
      id: extraId, code, name: records[0]!.courseName,
      credits: highestAttempt(records)?.originalCredits ?? records[0]!.originalCredits, suggestedSemester: '',
      courseType: 'elective', categoryId, groupId: null, importedExtra: true,
    }
    plan.courses.push(target)
  }
  for (const record of records) {
    record.categoryId = target?.categoryId ?? ''
    record.recognizedCourseId = target?.id ?? null
    record.courseNature ??= target && !target.importedExtra ? (target.courseType === 'required' ? '必修' : '选修') : null
    record.recognizedCredits = target && record.outcome === 'passed' ? record.originalCredits : 0
    record.recognitionStatus = !target ? 'pending' : record.outcome === 'passed' ? 'recognized' : 'unspecified'
    record.transcriptMatch = 'manual'
    record.codeMismatchPending = false
    record.nameMismatchPending = false
    record.classificationReview = null
    record.transcriptNotes = [target ? reason : '用户保留为待核实，不自动归类']
    record.requirementGroupPath = target ? categoryPath(plan, target.categoryId) : []
    record.reason = target ? reason : '课程对应待核实'
  }
  enrichImportedData(plan, state.attempts, state.student)
}
