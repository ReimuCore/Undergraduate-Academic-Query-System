import type { AppState } from '@/types'
import { auditCourseRecords } from '../academicAudit'
import { calculateAudit } from '../auditCalculator'
import { isImportedPlan } from './personalState'
import { groupAttempts, summarizeTranscript } from '../transcript'
import { enrichImportedData, IMPORT_REVISION } from './classification'

export function refreshImportedReport(state: AppState) {
  const plan = state.plans.find((item) => item.id === state.student.selectedPlanId)
  if (!plan || !isImportedPlan(plan)) return
  enrichImportedData(plan, state.attempts, state.student)
  state.importRevision = IMPORT_REVISION
  const report = calculateAudit({
    student: state.student, plan, attempts: state.attempts, recordsVersion: state.recordsVersion,
  })
  const catalog = auditCourseRecords(plan, state.attempts)
  const statusById = new Map(catalog.map((row) => [row.id, row.studyStatus]))
  for (const course of plan.courses) course.studyStatus = statusById.get(course.id)
  report.summary.basis = 'local_simulation'
  report.summary.basisLabel = '个人文件试算'
  report.summary.gpa = summarizeTranscript(state.attempts, plan).gpa
  state.student.gpa = report.summary.gpa
  report.summary.pendingRecognitionCount = new Set(state.attempts.filter((row) => row.recognitionStatus === 'pending' || row.codeMismatchPending || row.nameMismatchPending).map((row) => row.courseCode)).size
  const studying = groupAttempts(state.attempts).flatMap(group => group.best?.outcome === 'in_progress' ? [group.best] : [])
  report.summary.pendingCredits = studying.reduce((sum, row) => sum + row.originalCredits, 0)
  const visibleCatalog = catalog.filter(row => !plan.courses.find(course => course.id === row.id)?.completionChildIds?.length)
  report.summary.courseCounts = {
    catalog: visibleCatalog.length,
    passed: visibleCatalog.filter((row) => row.studyStatus === 'passed').length,
    failed: visibleCatalog.filter((row) => row.studyStatus === 'failed').length,
    notTaken: visibleCatalog.filter((row) => row.studyStatus === 'not_taken').length,
    studying: studying.length,
  }
  for (const category of plan.categories) {
    const progress = report.categoryProgress.find((item) => item.categoryId === category.id)
    if (!progress) continue
    const earned = progress.recognizedCredits
    const required = category.requiredCredits
    const belongs = (id: string) => {
      const visited = new Set<string>()
      while (id && !visited.has(id)) {
        if (id === category.id) return true
        visited.add(id); id = plan.categories.find(item => item.id === id)?.parentId ?? ''
      }
      return false
    }
    const rows = visibleCatalog.filter(row => belongs(row.requirementGroupId))
    progress.courseCounts = { catalog: rows.length, passed: rows.filter(row => row.studyStatus === 'passed').length, failed: rows.filter(row => row.studyStatus === 'failed').length, notTaken: rows.filter(row => row.studyStatus === 'not_taken').length, studying: rows.filter(row => row.studyStatus === 'studying').length }
    category.sourceCourseCount = progress.courseCounts.catalog
    category.sourcePassedCourseCount = progress.courseCounts.passed
    category.sourceEarnedCredits = earned
    category.sourceMissingCredits = required == null ? null : Math.max(0, required - earned)
    category.sourceIndicator = required == null ? 'rules_pending' : earned >= required ? progress.status === 'met' ? 'credits_met' : progress.status === 'pending' ? 'rules_pending' : 'node_not_passed' : null
  }
  state.report = report
}
