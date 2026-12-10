import { createEmptyState, hasImportedFiles } from './emptyState'
import { SCHEMA_VERSION, STORAGE_KEY } from '@/types'
import type { AppState, AuditReport, CourseAttempt, CurriculumPlan, StudentProfile } from '@/types'
import { refreshImportedReport } from './imports/personalReport'
import { IMPORT_REVISION } from './imports/classification'
import { cloneData } from '@/utils/clone'

let memory: AppState | null = null
const PERSONAL_KEY = 'uaqs.academic.profiles.v1'
let activePersonalId: string | null | undefined

interface SavedProfiles {
  selectedId: string | null
  profiles: AppState[]
}

function readProfiles(): SavedProfiles {
  try {
    const parsed = JSON.parse(localStorage.getItem(PERSONAL_KEY) || '{}') as Partial<SavedProfiles> | null
    const profiles = Array.isArray(parsed?.profiles) ? parsed.profiles.filter(isAppState).filter(hasImportedFiles) : []
    const selectedId = profiles.find((state) => state.student.id === parsed?.selectedId)?.student.id ?? null
    let upgraded = false
    for (const profile of profiles) if (profile.importRevision !== IMPORT_REVISION) {
      refreshImportedReport(profile); upgraded = true
    }
    if (upgraded) {
      try { writeProfiles({ selectedId, profiles }) }
      catch { /* 存储暂不可写时仍展示当前档案，不把升级失败当作没有档案。 */ }
    }
    return { selectedId, profiles }
  } catch {
    return { selectedId: null, profiles: [] }
  }
}

function writeProfiles(value: SavedProfiles) {
  try {
    localStorage.setItem(PERSONAL_KEY, JSON.stringify(value))
  } catch {
    throw new Error('无法写入浏览器本地存储，档案没有保存')
  }
}

export function listProfiles() {
  return readProfiles().profiles.map(({ student }) => ({ id: student.id, name: student.name }))
}

export function selectProfile(id: string | null) {
  const saved = readProfiles()
  if (id && !saved.profiles.some((state) => state.student.id === id)) throw new Error('找不到该个人档案')
  writeProfiles({ ...saved, selectedId: id })
  activePersonalId = id
  return cloneData(readState())
}

export function addProfile(state: AppState) {
  if (!hasImportedFiles(state)) throw new Error('请先导入培养方案和成绩单')
  const saved = readProfiles()
  const next = cloneData(state)
  if (saved.profiles.some(profile => profile.student.id === next.student.id)) throw new Error('该档案已保存，请重新解析后再导入')
  refreshImportedReport(next)
  writeProfiles({ selectedId: next.student.id, profiles: [...saved.profiles, next] })
  activePersonalId = next.student.id
  return next
}

export function deleteProfile(id: string) {
  const saved = readProfiles()
  const current = activePersonalId === undefined ? saved.selectedId : activePersonalId
  const profiles = saved.profiles.filter((state) => state.student.id !== id)
  const selectedId = saved.selectedId === id ? null : saved.selectedId
  writeProfiles({ selectedId, profiles })
  activePersonalId = current === id ? null : current
  return cloneData(readState())
}

export function readState() {
  if (!memory) memory = loadFromStorage()
  const saved = readProfiles()
  if (activePersonalId === undefined) activePersonalId = saved.selectedId
  if (activePersonalId) {
    const personal = saved.profiles.find((state) => state.student.id === activePersonalId)
    if (!personal) throw new Error('当前档案已被删除，请切换档案')
    return personal
  }
  return memory
}

export function writeState(state: AppState) {
  if (activePersonalId) {
    const saved = readProfiles()
    if (state.student.id !== activePersonalId || !saved.profiles.some((profile) => profile.student.id === activePersonalId)) {
      throw new Error('当前档案已变化，请重新操作')
    }
    refreshImportedReport(state)
    writeProfiles({ ...saved, profiles: saved.profiles.map((profile) => profile.student.id === activePersonalId ? state : profile) })
    return
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    throw new Error('无法写入浏览器本地存储，数据没有保存成功')
  }
  memory = state
}

export function updateState(mutator: (draft: AppState) => void) {
  const draft = cloneData(readState())
  mutator(draft)
  writeState(draft)
  return cloneData(draft)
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
    if (!raw) return persistEmpty()
    const parsed: unknown = JSON.parse(raw)
    if (!isAppState(parsed) || !hasImportedFiles(parsed)) return persistEmpty()
    return parsed
  } catch {
    return persistEmpty()
  }
}

function persistEmpty() {
  const state = createEmptyState()
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 存储不可用时仍展示空白占位状态。
  }
  return state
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
  return Boolean(student.id && student.name && student.studentNumber && typeof student.selectedPlanId === 'string')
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
