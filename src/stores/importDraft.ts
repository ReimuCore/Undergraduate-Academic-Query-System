import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { AppState } from '@/types'
import { SCHEMA_VERSION } from '@/types'
import type { ImportResponse } from '@/types/structured'
import type { PersonalRecord } from '@/services/imports/types'
import { enrichImportedData, IMPORT_REVISION } from '@/services/imports/classification'

export const IMPORT_DRAFT_KEY = 'uaqs.import.draft.v1'
export interface ImportFileInfo { name: string; size: number; lastModified: number; type: string }
type SelectedFile = File | ImportFileInfo
const metadata = (file: SelectedFile | null): ImportFileInfo | null => file ? ({ name: file.name, size: file.size, lastModified: file.lastModified, type: file.type }) : null
export const isImportFile = (file: SelectedFile | null): file is File => typeof File !== 'undefined' && file instanceof File

interface DraftSnapshot {
  version: 1
  name: string
  planFile: ImportFileInfo | null
  gradeFile: ImportFileInfo | null
  planFingerprint: string | null
  extraction: ImportResponse | null
  parsedRecords: PersonalRecord[]
  planIndex: number | null
  draft: AppState | null
  showAll: boolean
  branchChoices: Array<[number, Record<string, number>]>
  confirmedNames: Array<[number, Record<string, string>]>
}

/** 未确认的导入与正式档案分开；当前标签页内切页、刷新可恢复，不保存原始文件字节。 */
export const useImportDraftStore = defineStore('import-draft', () => {
  const name = ref('')
  const planFile = shallowRef<SelectedFile | null>(null)
  const gradeFile = shallowRef<SelectedFile | null>(null)
  const parsing = ref(false)
  const draft = ref<AppState | null>(null)
  const showAll = ref(false)
  const extraction = ref<ImportResponse | null>(null)
  const parsedRecords = ref<PersonalRecord[]>([])
  const planFingerprint = ref<string | null>(null)
  const planIndex = ref<number | null>(null)
  const branchChoices = ref(new Map<number, Record<string, number>>())
  const confirmedNames = ref(new Map<number, Record<string, string>>())
  let warned = false

  function persist() {
    try {
      if (!planFile.value && !gradeFile.value && !extraction.value && !draft.value && !name.value) {
        sessionStorage.removeItem(IMPORT_DRAFT_KEY)
        return
      }
      const snapshot: DraftSnapshot = {
        version: 1, name: name.value, planFile: metadata(planFile.value), gradeFile: metadata(gradeFile.value),
        planFingerprint: planFingerprint.value, extraction: extraction.value, parsedRecords: parsedRecords.value,
        planIndex: planIndex.value, draft: draft.value, showAll: showAll.value,
        branchChoices: [...branchChoices.value], confirmedNames: [...confirmedNames.value],
      }
      sessionStorage.setItem(IMPORT_DRAFT_KEY, JSON.stringify(snapshot))
      warned = false
    } catch {
      try { sessionStorage.removeItem(IMPORT_DRAFT_KEY) } catch { /* 内存中的草稿继续保留。 */ }
      if (!warned) { warned = true; ElMessage.warning('浏览器未能暂存导入结果，切换页面仍可继续核对，刷新前请保存档案。') }
    }
  }

  function restore() {
    let value: DraftSnapshot
    try {
      const text = sessionStorage.getItem(IMPORT_DRAFT_KEY)
      if (!text) return
      value = JSON.parse(text)
      if (value.version !== 1 || typeof value.name !== 'string' || !Array.isArray(value.parsedRecords) || !Array.isArray(value.branchChoices) || !Array.isArray(value.confirmedNames)) return
      const entries = (items: unknown[], type: 'number' | 'string') => items.every(item => Array.isArray(item) && item.length === 2 && Number.isInteger(item[0]) && item[1] && typeof item[1] === 'object' && Object.values(item[1]).every(value => typeof value === type))
      if (!entries(value.branchChoices, 'number') || !entries(value.confirmedNames, 'string')) return
      if (value.parsedRecords.some(row => !row || typeof row.id !== 'string' || typeof row.code !== 'string' || typeof row.name !== 'string' || !Number.isFinite(row.credits) || typeof row.grade !== 'string' || typeof row.academicYear !== 'string' || typeof row.term !== 'string')) return
      const validFile = (file: ImportFileInfo | null) => !file || typeof file.name === 'string' && typeof file.size === 'number' && typeof file.lastModified === 'number' && typeof file.type === 'string'
      if (!validFile(value.planFile) || !validFile(value.gradeFile)) return
      if (value.extraction && (value.extraction.result?.schemaVersion !== 3 || !Array.isArray(value.extraction.result.plans) || !value.extraction.result.plans.length || !value.extraction.validation?.valid || !Array.isArray(value.extraction.validation.warnings) || !Array.isArray(value.extraction.warnings))) return
      if (value.draft && (value.draft.schemaVersion !== SCHEMA_VERSION || !value.draft.plans?.length || !Array.isArray(value.draft.attempts) || !value.draft.student)) return
    } catch { return }
    name.value = value.name
    planFile.value = value.planFile; gradeFile.value = value.gradeFile
    planFingerprint.value = value.planFingerprint
    extraction.value = value.extraction; parsedRecords.value = value.parsedRecords
    planIndex.value = Number.isInteger(value.planIndex) && value.extraction?.result.plans[value.planIndex!] ? value.planIndex : null
    draft.value = value.draft; showAll.value = value.showAll === true
    branchChoices.value = new Map(value.branchChoices); confirmedNames.value = new Map(value.confirmedNames)
    if (draft.value && draft.value.importRevision !== IMPORT_REVISION) {
      enrichImportedData(draft.value.plans[0]!, draft.value.attempts, draft.value.student)
      draft.value.importRevision = IMPORT_REVISION
    }
    // 上次正式保存成功但刷新发生在清理之前时，不恢复已保存的那份草稿。
    try {
      const profiles = JSON.parse(localStorage.getItem('uaqs.academic.profiles.v1') || '{}')
      if (draft.value && profiles.profiles?.some((profile: AppState) => profile.student.id === draft.value!.student.id)) reset()
    } catch { /* 不影响有效草稿恢复。 */ }
  }

  function reset() {
    name.value = ''; planFile.value = null; gradeFile.value = null; planFingerprint.value = null
    extraction.value = null; parsedRecords.value = []; planIndex.value = null; draft.value = null; showAll.value = false
    branchChoices.value.clear(); confirmedNames.value.clear()
    persist()
  }

  async function setFile(file: File | null, type: 'plan' | 'grades') {
    if (parsing.value) return
    if (type === 'grades') {
      gradeFile.value = file; parsedRecords.value = []; draft.value = null; confirmedNames.value.clear()
      persist()
      return
    }
    if (!file) {
      planFile.value = null; planFingerprint.value = null; extraction.value = null; planIndex.value = null; draft.value = null
      branchChoices.value.clear(); confirmedNames.value.clear(); persist()
      return
    }
    if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 培养方案')
    if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('培养方案须为非空文件，且不能超过 10 MB')
    parsing.value = true
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      const fingerprint = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
      const same = planFingerprint.value === fingerprint && extraction.value
      if (!same) {
        extraction.value = null; planIndex.value = null; branchChoices.value.clear(); confirmedNames.value.clear(); draft.value = null
      } else if (planFile.value?.name !== file.name) draft.value = null
      planFile.value = file; planFingerprint.value = fingerprint
      persist()
    } finally { parsing.value = false }
  }

  restore()
  watch([name, planFile, gradeFile, extraction, parsedRecords, planIndex, draft, showAll, branchChoices, confirmedNames], persist, { deep: true })
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', persist)
    onScopeDispose(() => window.removeEventListener('pagehide', persist))
  }

  return { name, planFile, gradeFile, parsing, draft, showAll, extraction, parsedRecords, planIndex, branchChoices, confirmedNames, setFile, reset, persist }
})
