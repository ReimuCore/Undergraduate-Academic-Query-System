import type { AppState } from '@/types'
import { legacyState } from '@/personal/legacyState'
import { loadProfiles, selectedProfileId } from '@/personal/storage'
import { markReportStale, readState, resetToSeed, updateState } from './repository'
import { wait } from './wait'

/** 学生档案与全量快照。接入 FastAPI 时替换本文件，页面继续调用这些函数。 */

export async function loadState(): Promise<AppState> {
  await wait(80)
  const profiles = loadProfiles()
  const profile = profiles.find((item) => item.id === selectedProfileId()) ?? profiles[0]
  return profile ? legacyState(profile) : structuredClone(readState())
}

export async function resetDemo(): Promise<AppState> {
  await wait(200)
  return resetToSeed()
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
