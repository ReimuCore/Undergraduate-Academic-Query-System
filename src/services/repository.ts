import { createSeedState } from '@/mocks/demoData'
import { migrateDemoMetadata } from '@/mocks/snapshotData'
import { SCHEMA_VERSION, STORAGE_KEY } from '@/types'
import type { AppState, AuditReport, CourseAttempt, CurriculumPlan, StudentProfile } from '@/types'

let memory: AppState | null = null

export function readState() {
  if (!memory) memory = loadFromStorage()
  return memory
}

export function writeState(state: AppState) {
  memory = state
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    throw new Error('无法写入浏览器本地存储，演示数据没有保存成功')
  }
}

export function updateState(mutator: (draft: AppState) => void) {
  const draft = structuredClone(readState())
  mutator(draft)
  writeState(draft)
  return structuredClone(draft)
}

export function resetToSeed() {
  const seed = createSeedState()
  writeState(seed)
  return structuredClone(seed)
}

/** 成绩变化后只把旧报告标成过期，不在这里改写审核结论。 */
export function markRecordsChanged(state: AppState) {
  state.recordsVersion += 1
  state.recordsUpdatedAt = formatTimestamp(new Date())
  markReportStale(state)
}

export function markReportStale(state: AppState) {
  if (!state.report) return
  state.report = { ...state.report, stale: true }
}

function loadFromStorage(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return persistSeed()
    const parsed: unknown = JSON.parse(raw)
    if (!isAppState(parsed)) return persistSeed()
    const migrated = migrateDemoMetadata(parsed)
    if (JSON.stringify(migrated) !== raw) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated))
      } catch {
        // 迁移结果仍可在本次打开时使用。
      }
    }
    return migrated
  } catch {
    return persistSeed()
  }
}

function persistSeed() {
  const seed = createSeedState()
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed))
  } catch {
    // 存储不可用时仍返回内存中的示例，页面可以继续演示。
  }
  return seed
}

function isAppState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false
  const state = value as AppState
  if (state.schemaVersion !== SCHEMA_VERSION) return false
  if (!isStudent(state.student)) return false
  if (!Array.isArray(state.attempts) || !Array.isArray(state.plans)) return false
  if (typeof state.recordsVersion !== 'number' || typeof state.recordsUpdatedAt !== 'string') return false
  if (state.report != null && !isReport(state.report)) return false
  if (!state.plans.every(isPlan) || !state.attempts.every(isAttempt)) return false
  return true
}

function isStudent(value: unknown): value is StudentProfile {
  if (!value || typeof value !== 'object') return false
  const student = value as StudentProfile
  return Boolean(student.id && student.name && student.studentNumber && student.selectedPlanId)
}

function isAttempt(value: unknown): value is CourseAttempt {
  if (!value || typeof value !== 'object') return false
  const attempt = value as CourseAttempt
  return Boolean(attempt.id && attempt.courseCode && attempt.outcome && attempt.recognitionStatus)
}

function isPlan(value: unknown): value is CurriculumPlan {
  if (!value || typeof value !== 'object') return false
  const plan = value as CurriculumPlan
  return Boolean(plan.id && plan.name && plan.version && Array.isArray(plan.rules) && Array.isArray(plan.courses))
}

function isReport(value: unknown): value is AuditReport {
  if (!value || typeof value !== 'object') return false
  const report = value as AuditReport
  return Boolean(report.id && report.planId && report.summary && Array.isArray(report.ruleResults) && Array.isArray(report.risks))
}

function formatTimestamp(date: Date) {
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
