import type { AppState } from '@/types'
import { assignCourse } from './imports/personalState'
import { addProfile, deleteProfile, listProfiles, markRecordsChanged, markReportStale, readState, selectProfile, updateState } from './repository'
import { wait } from './wait'
import { findRuleExpression } from './structuredAudit'
import { confirmCourseNameMatch } from './imports/classification'
import { cloneData } from '@/utils/clone'

export function confirmCourseNameMapping(code: string, targetId: string) {
  return updateState(state => {
    const plan = state.plans.find(plan => plan.id === state.student.selectedPlanId)
    if (!plan) throw new Error('当前档案没有培养方案')
    confirmCourseNameMatch(plan, state.attempts, code, targetId)
    markRecordsChanged(state)
  })
}

export function updateImportedProfileInfo(name: string, institution?: string) {
  return updateState(state => {
    state.student.name = name.trim() || state.student.name
    if (institution != null) state.student.institution = institution.trim() || '-'
    markRecordsChanged(state)
  })
}


export async function loadState(): Promise<AppState> {
  await wait(80)
  return cloneData(readState())
}

export { listProfiles }

export function switchProfile(id: string | null) {
  return selectProfile(id)
}

export function saveImportedProfile(state: AppState) {
  return addProfile(state)
}

export function removeImportedProfile(id: string) {
  return deleteProfile(id)
}

export function updateCourseMapping(code: string, courseId: string, categoryId: string) {
  return updateState((state) => {
    assignCourse(state, code, courseId, categoryId)
    markRecordsChanged(state)
  })
}

export function updateRuleSelection(ruleId: string, index: number | null) {
  return updateState(state => {
    const plan = state.plans.find(plan => plan.id === state.student.selectedPlanId)
    const expression = plan ? findRuleExpression(plan, ruleId) : null
    if (!plan || expression?.op !== 'OR') throw new Error('找不到可选择的规则分支')
    if (index != null && (!Number.isInteger(index) || index < 0 || index >= expression.children.length)) throw new Error('规则分支无效')
    plan.ruleSelections ??= {}
    if (index == null) delete plan.ruleSelections[ruleId]
    else plan.ruleSelections[ruleId] = index
    markRecordsChanged(state)
  })
}

export async function selectPlan(planId: string): Promise<AppState> {
  await wait(180)
  return updateState((state) => {
    const plan = state.plans.find((item) => item.id === planId)
    if (!plan) throw new Error('找不到该培养方案')
    if (plan.status !== 'confirmed') throw new Error('草稿方案不能用于毕业审核，请先确认方案')
    state.student.selectedPlanId = plan.id
    markReportStale(state)
  })
}
