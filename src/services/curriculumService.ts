import type { CurriculumPlan } from '@/types'
import { cloneData } from '@/utils/clone'
import { createId } from '@/utils/id'
import { formatNow } from '@/utils/format'
import { syncPlanTotals, validatePlan } from '@/utils/validate'
import { markReportStale, updateState } from './repository'
import { wait } from './wait'


export async function createDraftFrom(planId: string) {
  await wait(220)
  let createdId = ''
  const state = updateState((draft) => {
    const source = draft.plans.find((plan) => plan.id === planId)
    if (!source) throw new Error('找不到要复制的培养方案')
    if (source.structured) throw new Error('结构化方案请通过上传修订后的文件生成新方案，避免只修改分类而遗漏规则树')
    const copy = cloneData(source)
    copy.id = createId('plan')
    copy.status = 'draft'
    copy.version = `${source.version}-draft`
    copy.name = `${source.name}（草稿）`
    copy.basedOnVersion = source.version
    copy.updatedAt = formatNow()
    copy.note = `基于 ${source.version} 创建的方案草稿。确认前不能用于审核，原版本保持不变。`
    draft.plans.push(copy)
    createdId = copy.id
  })
  return { state, createdId }
}

export async function deleteDraft(planId: string) {
  await wait(180)
  return updateState((state) => {
    const plan = state.plans.find((item) => item.id === planId)
    if (!plan) throw new Error('找不到该培养方案')
    if (plan.status !== 'draft') throw new Error('已确认方案需要保留，不能直接删除')
    if (state.student.selectedPlanId === planId) throw new Error('当前审核方案不能删除')
    state.plans = state.plans.filter((item) => item.id !== planId)
  })
}

export async function commitPlan(plan: CurriculumPlan, options: { confirm: boolean; makeCurrent: boolean }) {
  await wait(280)
  return updateState((state) => {
    const next = cloneData(plan)
  if (next.structured) throw new Error('结构化方案请在档案导入中通过文件更新')
    if (!next.id) next.id = createId('plan')
    syncPlanTotals(next)
    next.status = options.confirm ? 'confirmed' : 'draft'
    next.updatedAt = formatNow()
    const errors = validatePlan(next)
    if (errors.length > 0) throw new Error(errors.join('；'))
    const index = state.plans.findIndex((item) => item.id === next.id)
    if (index >= 0) {
      const current = state.plans[index]!
      if (current.status === 'confirmed') {
        throw new Error('已确认方案不能直接覆盖。请先基于该版本创建草稿，再确认新版本。')
      }
      state.plans[index] = next
    } else {
      state.plans.push(next)
    }
    if (options.confirm && (options.makeCurrent || state.student.selectedPlanId === next.id)) {
      state.student.selectedPlanId = next.id
      markReportStale(state)
    }
  })
}
