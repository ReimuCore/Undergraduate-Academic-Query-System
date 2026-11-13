import type { CourseCategory } from '@/types'

export type PlanNodeKind = 'information' | 'course_collection' | 'structural' | 'credit'

const displayTitles: Record<string, string> = {
  innovation_information: '创新创业活动认定',
}

const treeAliases: Record<string, string> = {
  ideology: '思想政治理论',
  military_sports: '军事体育',
  mental_health: '心理健康教育',
  career: '职业发展与就业',
  innovation_information: '创新创业活动认定',
}

const studyLabels: Record<string, string> = {
  passed: '已通过',
  failed: '未通过',
  not_taken: '未修',
  studying: '在修',
}

export function formatCredit(value: number | null | undefined) {
  return value == null ? '—' : String(value)
}

export function roundCredit(value: number) {
  return Math.round(value * 10) / 10
}

export function categoryTitle(category: CourseCategory) {
  return displayTitles[category.id] ?? category.name
}

export function treeLabel(category: CourseCategory) {
  return treeAliases[category.id] ?? categoryTitle(category)
}

export function planNodeKind(category: CourseCategory): PlanNodeKind {
  if (category.id === 'innovation_information' || category.sourceIndicator === 'information_missing') return 'information'
  if (category.id === 'other_courses') return 'course_collection'
  if (category.showCreditValues !== true) return 'structural'
  return 'credit'
}

export function creditsMet(category: CourseCategory) {
  return category.sourceIndicator === 'credits_met' || category.sourceIndicator === 'credits_exceeded'
}

export function categoryStatusText(category: CourseCategory) {
  if (planNodeKind(category) === 'information') return '待核实'
  if (category.showCreditValues !== true) return '课程分组'
  if (category.sourceIndicator === 'node_not_passed') return '子类未满足'
  return creditsMet(category) ? '学分已满足' : '学分未满'
}

export function categoryBadgeClass(category: CourseCategory) {
  if (creditsMet(category)) return 'cp-badge cp-met'
  if (category.showCreditValues !== true && planNodeKind(category) !== 'information') return 'cp-badge cp-neutral'
  return 'cp-badge'
}

export function categoryDescription(category: CourseCategory, childCount: number) {
  const kind = planNodeKind(category)
  if (kind === 'information') return '完成情况请在实践教学中查看；活动认定结果待核实。'
  if (kind === 'course_collection') return '此处展示未归入主修分组的其他课程记录。'
  if (category.showCreditValues !== true) return '选择下方子类，查看对应的学分要求和课程。'
  if (category.id === 'general_elective') return '总学分已满足，仍需完成五史课1学分。'
  if (category.childOperator === 'OR') return '以下两个方向任选其一完成，当前尚未指定方向。'
  if (childCount > 0) return '各子类条件需分别满足，不能仅用其他类别的超额学分抵扣。'
  if (category.id === 'personalized') return '本类别学分要求已满足；课程池中仍可包含未通过记录。'
  return '按本组最低学分要求完成，在修课程通过后计入已获学分。'
}

export function childStatusText(category: CourseCategory) {
  if (category.sourceIndicator === 'node_not_passed') return '子类未满足'
  if (creditsMet(category)) return '学分已满足'
  return `待修${formatCredit(category.sourceMissingCredits)}学分`
}

export function ancestorIds(categories: CourseCategory[], id: string) {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const chain: string[] = []
  const seen = new Set<string>()
  let current = byId.get(id)
  while (current?.parentId) {
    if (seen.has(current.parentId)) break
    seen.add(current.parentId)
    const parent = byId.get(current.parentId)
    if (!parent) break
    chain.unshift(parent.id)
    current = parent
  }
  return chain
}

export function descendantCategoryIds(categories: CourseCategory[], id: string): string[] {
  const children = categories.filter((category) => category.parentId === id).map((category) => category.id)
  return [id, ...children.flatMap((childId) => descendantCategoryIds(categories, childId))]
}

export function planStudyLabel(status: string | null | undefined) {
  if (!status) return '—'
  return studyLabels[status] ?? status
}

export function planStudyClass(status: string | null | undefined) {
  if (status === 'passed' || status === 'failed' || status === 'studying' || status === 'not_taken') {
    return `cp-course-status cp-status-${status}`
  }
  return 'cp-course-status'
}

export function suggestedTerm(value: string) {
  const matched = value.match(/^(\d{4}-\d{4}) 第(\d+)学期$/)
  if (!matched?.[1] || !matched[2]) return null
  return { year: matched[1], semester: matched[2] }
}

export function evidenceLines(category: CourseCategory, categories: CourseCategory[], snapshotDate: string) {
  const children = categories.filter((item) => item.parentId === category.id)
  const lines = [`依据：${snapshotDate}匿名学业快照中的“${category.name}”分组。`]
  if (category.showCreditValues === true) {
    lines.push(
      `源页面要求${formatCredit(category.requiredCredits)}学分，已获${formatCredit(category.sourceEarnedCredits)}学分，未获${formatCredit(category.sourceMissingCredits)}学分。`,
    )
  }
  if (category.childOperator === 'AND') lines.push('子类关系：各项条件分别满足（AND）。')
  if (category.childOperator === 'OR') lines.push('方向关系：任选一个方向完成（OR）；当前没有已确认的方向指定记录。')
  if (category.id === 'classroom') {
    const sum = roundCredit(children.reduce((total, child) => total + (child.requiredCredits ?? 0), 0))
    const parent = category.requiredCredits ?? 0
    const diff = roundCredit(Math.abs(parent - sum))
    lines.push(`可见直属子类要求合计${sum}，与父节点${parent}相差${diff}学分，需核对原始方案，未擅自分配差额。`)
  }
  if (category.id === 'general_elective') {
    const five = categories.find((item) => item.id === 'five_histories')
    lines.push(
      `总学分${formatCredit(category.sourceEarnedCredits)}/${formatCredit(category.requiredCredits)}，但五史课${formatCredit(five?.sourceEarnedCredits)}/${formatCredit(five?.requiredCredits)}，不能仅凭总学分判断完成。`,
    )
  }
  if (planNodeKind(category) === 'information') lines.push('该节点是活动认定信息，不参与总学分及进度累计。')
  return lines
}
