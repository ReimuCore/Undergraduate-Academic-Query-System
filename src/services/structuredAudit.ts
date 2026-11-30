import type { AuditRuleResult, CourseAttempt, CurriculumPlan, RuleStatus } from '@/types'
import type { CourseSelector, RuleExpression, RuleEvaluation } from '@/types/structured'
import { effectiveCourseAttempts, groupAttempts, highestAttempt } from './transcript.ts'
import { completionRules } from './imports/courseComposition.ts'

export interface GrantedCourse {
  key: string; courseId: string; aliases: string[]; credits: number; categoryId: string; originalCategoryId: string; attempt: CourseAttempt
}
const round = (value: number) => Math.round(value * 100) / 100
const statusAll = (rows: RuleEvaluation[]) => rows.some(row => row.status === 'unmet') ? 'unmet' : rows.some(row => row.status === 'pending') ? 'pending' : 'met'
export const ruleSelectionKey = (ruleId: string, path: number[]) => path.length ? JSON.stringify([ruleId, path]) : ruleId
export function findRuleExpression(plan: CurriculumPlan, key: string) {
  let ruleId = key, indices: number[] = []
  if (!plan.structured?.rules.some(rule => rule.id === key)) {
    try {
      const value: unknown = JSON.parse(key)
      if (!Array.isArray(value) || typeof value[0] !== 'string' || !Array.isArray(value[1]) || !value[1].every(index => Number.isInteger(index) && index >= 0)) return null
      ruleId = value[0]; indices = value[1]
    } catch { return null }
  }
  let node = plan.structured?.rules.find(rule => rule.id === ruleId)?.expression
  for (const index of indices) node = node && 'children' in node ? node.children[index] : undefined
  return node ?? null
}

export function selectedCategoryBranches(plan: CurriculumPlan) {
  const selected = new Map<string, string>()
  const categoryOf = (node: RuleExpression) => {
    if (node.op !== 'CREDITS' || node.selector.kind !== 'set' || node.selector.courseIds.length) return null
    const selector = node.selector
    if (selector.categoryIds.length === 1 && !selector.poolIds.length) return selector.categoryIds[0]!
    const pool = !selector.categoryIds.length && selector.poolIds.length === 1 ? plan.structured?.coursePools.find(pool => pool.id === selector.poolIds[0]) : null
    return pool?.categoryIds.length === 1 && !pool.courseIds.length ? pool.categoryIds[0]! : null
  }
  for (const [key, index] of Object.entries(plan.ruleSelections ?? {})) {
    const node = findRuleExpression(plan, key)
    if (node?.op !== 'OR') continue
    const ids = node.children.map(categoryOf), parents = ids.map(id => plan.categories.find(category => category.id === id)?.parentId)
    if (parents[0] && parents.every(id => id === parents[0]) && ids[index]) selected.set(parents[0], ids[index]!)
  }
  return selected
}

/** 按结构化关系审核；课程学分始终只分配到一个类别，重修采用最高分记录。 */
export function evaluateStructuredPlan(plan: CurriculumPlan, attempts: CourseAttempt[]) {
  attempts = effectiveCourseAttempts(attempts, plan)
  const source = plan.structured!
  const byId = new Map(plan.courses.map(course => [course.id, course]))
  const categoryById = new Map(plan.categories.map(category => [category.id, category]))
  const ancestors = (id: string) => {
    const ids = new Set<string>()
    while (id && !ids.has(id)) { ids.add(id); id = categoryById.get(id)?.parentId ?? '' }
    return ids
  }
  const categoryContains = (parent: string, id: string) => ancestors(id).has(parent)
  const members = (selection: { categoryIds: string[]; courseIds: string[] }) => new Set(plan.courses.filter(course => selection.courseIds.includes(course.id) || selection.categoryIds.some(id => categoryContains(id, course.categoryId))).map(course => course.id))
  const pools = new Map(source.coursePools.map(pool => [pool.id, members(pool)]))
  const grants: GrantedCourse[] = []
  const canonical = new Map<string, Array<{ courseId: string; attempt: CourseAttempt }>>()
  for (const group of groupAttempts(attempts.filter(row => row.recognizedCourseId != null))) {
    const row = group.best, course = row?.recognizedCourseId ? byId.get(row.recognizedCourseId) : null
    if (!row || !course || group.comparisonPending || row.outcome !== 'passed' || row.recognitionStatus !== 'recognized') continue
    const key = course.code ? 'code:' + course.code.trim().toUpperCase() : 'id:' + course.id
    const list = canonical.get(key) ?? []; list.push({ courseId: course.id, attempt: row }); canonical.set(key, list)
  }
  for (const [key, list] of canonical) {
    const best = highestAttempt(list.map(item => item.attempt))!
    const courseId = list.find(item => item.attempt.id === best.id)!.courseId, course = byId.get(courseId)!
    grants.push({ key, courseId, aliases: list.map(item => item.courseId), credits: best.recognizedCredits, categoryId: course.categoryId, originalCategoryId: course.categoryId, attempt: best })
  }
  function selectedGrants(selection: CourseSelector, credit = false) {
    if (selection.kind === 'all') return grants
    const direct = new Set(selection.courseIds)
    const pooled = new Set(selection.poolIds.flatMap(id => [...(pools.get(id) ?? [])]))
    return grants.filter(grant => {
      if (selection.categoryIds.some(id => categoryContains(id, grant.categoryId))) return true
      if (credit && grant.categoryId !== grant.originalCategoryId) return false
      return grant.aliases.some(id => direct.has(id) || pooled.has(id))
    })
  }
  function evaluate(node: RuleExpression, ruleId = '', path: number[] = []): RuleEvaluation {
    const choice = plan.ruleSelections?.[ruleSelectionKey(ruleId, path)]
    const base: RuleEvaluation = { op: node.op, label: node.label, status: 'pending', actual: null, required: null, unit: 'none', explanation: '', children: [], courseIds: [] }
    if ('children' in node) {
      const children = node.children.map((child, index) => evaluate(child, ruleId, [...path, index])), met = children.filter(child => child.status === 'met').length, pending = children.filter(child => child.status === 'pending').length
      base.children = children
      base.courseIds = [...new Set(children.flatMap(child => child.courseIds))]
      if (node.op === 'AND') { base.status = statusAll(children); base.actual = met; base.required = children.length; base.explanation = '全部子条件均需满足' }
      else if (node.op === 'OR') {
        base.status = choice != null && children[choice] ? children[choice]!.status : met ? 'met' : pending ? 'pending' : 'unmet'
        base.actual = choice != null ? Number(children[choice]?.status === 'met') : Math.min(1, met); base.required = 1
        base.explanation = choice != null ? '按已选择分支核对：' + children[choice]?.label : '任一分支满足即可，多修不影响通过'
      } else {
        base.status = met >= node.min ? 'met' : met + pending >= node.min ? 'pending' : 'unmet'
        base.actual = Math.min(met, node.max ?? met); base.required = node.min
        base.explanation = '选用至少 ' + node.min + ' 个满足要求的分支' + (node.max == null ? '' : '，至多选用 ' + node.max + ' 个；允许多修')
      }
      return base
    }
    if (node.op === 'REVIEW') { base.explanation = node.reason; return base }
    if (node.op === 'COURSE') {
      const grant = grants.find(grant => grant.aliases.includes(node.courseId))
      base.courseIds = [node.courseId]; base.actual = Number(Boolean(grant)); base.required = 1; base.unit = 'course'
      const courseCode = byId.get(node.courseId)?.code
      const pending = attempts.some(row => (row.recognizedCourseId === node.courseId || (courseCode && row.courseCode === courseCode)) && row.recognitionStatus !== 'excluded' && (row.recognitionStatus === 'pending' || row.outcome === 'pending_grade' || row.outcome === 'in_progress'))
      base.status = grant ? 'met' : pending ? 'pending' : 'unmet'; base.explanation = grant ? '已通过' : pending ? '修读或认定尚未完成' : '尚未确认通过'; return base
    }
    if (node.op === 'CREDITS' || node.op === 'COURSE_COUNT') {
      const selected = selectedGrants(node.selector, node.op === 'CREDITS')
      base.courseIds = selected.flatMap(grant => grant.aliases)
      base.actual = node.op === 'CREDITS' ? round(selected.reduce((sum, grant) => sum + grant.credits, 0)) : Math.min(selected.length, node.max ?? selected.length)
      base.required = node.min; base.unit = node.op === 'CREDITS' ? 'credit' : 'course'
      base.status = base.actual + 0.001 >= node.min ? 'met' : 'unmet'
      base.explanation = '已计入 ' + base.actual + (node.op === 'CREDITS' ? ' 学分' : ' 门') + '，最低要求 ' + node.min
      return base
    }
    if (node.op === 'RATIO') {
      const top = selectedGrants(node.numerator, true), bottom = selectedGrants(node.denominator, true)
      if (top.some(grant => !bottom.some(row => row.key === grant.key))) { base.explanation = '比例分子不属于分母的课程集合，需核对规则范围'; return base }
      const numerator = top.reduce((sum, grant) => sum + grant.credits, 0)
      const denominator = bottom.reduce((sum, grant) => sum + grant.credits, 0)
      base.actual = denominator ? round(numerator / denominator * 100) : null; base.required = node.minPercent; base.unit = 'percent'
      base.status = base.actual == null ? 'pending' : base.actual >= node.minPercent ? 'met' : 'unmet'
      base.explanation = denominator ? numerator + ' / ' + denominator + ' 学分' : '分母尚无可计入学分'; return base
    }
    const before = node.beforeCourseIds.map(id => grants.find(grant => grant.aliases.includes(id)))
    const after = node.afterCourseIds.map(id => grants.find(grant => grant.aliases.includes(id)))
    const term = (row: GrantedCourse | undefined) => {
      if (!row) return null
      const passes = attempts.filter(attempt => attempt.recognitionStatus === 'recognized' && attempt.outcome === 'passed' && attempt.recognizedCourseId && row.aliases.includes(attempt.recognizedCourseId))
      if (!passes.length || passes.some(attempt => !attempt.gradeAcademicYear || !attempt.gradeSemester)) return null
      return Math.min(...passes.map(attempt => Number(attempt.gradeAcademicYear!.slice(0, 4)) * 10 + attempt.gradeSemester!))
    }
    const beforeTerms = before.map(term), afterTerms = after.map(term)
    base.courseIds = [...node.beforeCourseIds, ...node.afterCourseIds]
    if (before.some(row => !row)) { base.status = 'unmet'; base.explanation = '先修课程尚未确认通过' }
    else if (after.some(row => !row) || [...beforeTerms, ...afterTerms].some(value => value == null)) base.explanation = '缺少后续课程成绩或学期，先修顺序待核对'
    else {
      const lastBefore = Math.max(...beforeTerms as number[]), firstAfter = Math.min(...afterTerms as number[])
      base.status = lastBefore < firstAfter ? 'met' : lastBefore === firstAfter ? 'pending' : 'unmet'
      base.explanation = base.status === 'met' ? '先修课程在后续课程之前通过' : '先修顺序需对照修读时间核对'
    }
    return base
  }
  const selectedPools = new Set<string>()
  function branchPools(node: RuleExpression) {
    if ('children' in node) { node.children.forEach(branchPools); return }
    if (!('selector' in node) || node.selector.kind !== 'set') return
    const selector = node.selector
    selector.poolIds.forEach(id => selectedPools.add(id))
    for (const pool of source.coursePools) {
      if (pool.categoryIds.length && pool.categoryIds.every(id => selector.categoryIds.includes(id)) && selector.categoryIds.every(id => pool.categoryIds.includes(id))) selectedPools.add(pool.id)
      if (pool.courseIds.length && pool.courseIds.every(id => selector.courseIds.includes(id)) && selector.courseIds.every(id => pool.courseIds.includes(id))) selectedPools.add(pool.id)
    }
  }
  function selectPools(node: RuleExpression, ruleId: string, path: number[] = []) {
    if (!('children' in node)) return
    if (node.op === 'OR') {
      let index = plan.ruleSelections?.[ruleSelectionKey(ruleId, path)]
      if (index == null) {
        const completed = node.children.flatMap((child, index) => evaluate(child, ruleId, [...path, index]).status === 'met' ? [index] : [])
        if (completed.length === 1) index = completed[0]
      }
      if (index != null && node.children[index]) { branchPools(node.children[index]!); selectPools(node.children[index]!, ruleId, [...path, index]) }
    } else node.children.forEach((child, index) => selectPools(child, ruleId, [...path, index]))
  }
  source.rules.filter(rule => rule.scope === 'major' && rule.modality === 'required').forEach(rule => selectPools(rule.expression, rule.id))
  let transfersPending = 0
  for (const grant of grants) {
    if ([...selectedPools].some(pool => grant.aliases.some(id => pools.get(pool)?.has(id)))) continue
    const applicable = source.creditTransfers.filter(transfer => selectedPools.has(transfer.whenPoolSelected) && grant.aliases.some(id => pools.get(transfer.fromPoolId)?.has(id)) && !grant.aliases.some(id => pools.get(transfer.whenPoolSelected)?.has(id)))
    const targets = new Set(applicable.map(transfer => transfer.toCategoryId))
    if (targets.size === 1) grant.categoryId = [...targets][0]!
    else if (targets.size > 1) transfersPending++
  }
  if (!selectedPools.size && source.creditTransfers.some(transfer => grants.some(grant => grant.aliases.some(id => pools.get(transfer.fromPoolId)?.has(id))))) transfersPending++
  const evaluations = new Map([...source.rules, ...completionRules(plan)].map(rule => [rule.id, rule.scope === 'unknown'
    ? { op: 'REVIEW', label: rule.name, status: 'pending', actual: null, required: null, unit: 'none', explanation: '适用范围不明确，需核对后再用于主修审核', children: [], courseIds: [] } as RuleEvaluation
    : evaluate(rule.expression, rule.id)]))
  const categoryCredits = new Map<string, number>()
  for (const grant of grants) for (const id of ancestors(grant.categoryId)) categoryCredits.set(id, round((categoryCredits.get(id) ?? 0) + grant.credits))
  const counted = plan.categories.filter(category => category.countsTowardTotal)
  const alternativeBuckets = plan.categories.filter(category => category.childOperator === 'OR' && counted.some(item => categoryContains(category.id, item.id)))
  const graduationCredits = round(grants.filter(grant => [...counted, ...alternativeBuckets].some(category => categoryContains(category.id, grant.categoryId))).reduce((sum, grant) => sum + grant.credits, 0))
  return { evaluations, grants, categoryCredits, graduationCredits, transfersPending }
}

/** 分类卡片与规则树使用同一结论；OR 的未选分支不会向父级传播“不满足”。 */
export function structuredCategoryStates(plan: CurriculumPlan, evaluated: ReturnType<typeof evaluateStructuredPlan>, ruleResults: AuditRuleResult[] = []) {
  const source = plan.structured!, constraints = new Map<string, Array<{ status: RuleStatus; reason: string }>>()
  const ancestry = (id: string) => {
    const result: string[] = []
    while (id && !result.includes(id)) { result.push(id); id = plan.categories.find(category => category.id === id)?.parentId ?? '' }
    return result
  }
  const selectors = (selector: CourseSelector) => selector.kind === 'all' ? [plan.rootCategoryId!] : [
    ...selector.categoryIds, ...selector.courseIds.map(id => plan.courses.find(course => course.id === id)?.categoryId ?? ''),
    ...selector.poolIds.flatMap(id => { const pool = source.coursePools.find(pool => pool.id === id); return pool ? [...pool.categoryIds, ...pool.courseIds.map(id => plan.courses.find(course => course.id === id)?.categoryId ?? '')] : [] }),
  ].filter(Boolean)
  function references(node: RuleExpression): string[] {
    if ('children' in node) return node.children.flatMap(references)
    if ('selector' in node) return selectors(node.selector)
    if (node.op === 'COURSE') return [plan.courses.find(course => course.id === node.courseId)?.categoryId ?? ''].filter(Boolean)
    if (node.op === 'RATIO') return [...selectors(node.numerator), ...selectors(node.denominator)]
    return []
  }
  const binding = (node: RuleExpression, fallback: string) => {
    const ids = references(node)
    return ids.length ? ancestry(ids[0]!).find(id => ids.every(other => ancestry(other).includes(id))) ?? fallback : fallback
  }
  const add = (id: string, status: RuleStatus, reason: string, boundary = '') => {
    for (const parent of ancestry(id)) {
      if (parent === boundary) break
      const rows = constraints.get(parent) ?? []; rows.push({ status, reason }); constraints.set(parent, rows)
    }
  }
  function walk(node: RuleExpression, evaluation: RuleEvaluation | undefined, fallback: string, boundary = '') {
    if (!evaluation) return
    const id = binding(node, fallback)
    add(id, evaluation.status, node.label + '：' + (evaluation.explanation || ({ met: '已满足', unmet: '未满足', pending: '待核对' }[evaluation.status])), boundary)
    if ('children' in node) node.children.forEach((child, index) => walk(child, evaluation.children[index], id, node.op === 'OR' || node.op === 'CHOOSE' ? id : boundary))
  }
  for (const rule of source.rules.filter(rule => rule.modality === 'required' && ['major', 'unknown'].includes(rule.scope))) {
    const core = plan.rules.find(item => item.id === rule.id)
    walk(rule.expression, evaluated.evaluations.get(rule.id), core?.categoryId ?? plan.rootCategoryId ?? '')
  }
  for (const rule of plan.rules.filter(rule => !rule.expression)) {
    const result = ruleResults.find(item => item.ruleId === rule.id)
    const met = rule.courseIds.every(id => evaluated.grants.some(grant => grant.aliases.includes(id)))
    const status = result?.status ?? (rule.type === 'required_courses' ? met ? 'met' : 'unmet' : 'pending')
    add(rule.categoryId, status, result?.explanation || rule.name)
  }
  for (const rule of ruleResults.filter(rule => rule.ruleType === 'unsupported')) add(rule.categoryId, rule.status, rule.explanation)
  if (source.issues.length) add(plan.rootCategoryId ?? '', 'pending', '培养方案包含待核对事项')
  return new Map(plan.categories.map(category => {
    const rows = constraints.get(category.id) ?? [], earned = evaluated.categoryCredits.get(category.id) ?? 0
    const creditShort = category.requiredCredits != null && earned + 0.001 < category.requiredCredits
    const status: RuleStatus = creditShort || rows.some(row => row.status === 'unmet') ? 'unmet' : rows.some(row => row.status === 'pending') || category.requiredCredits == null && !rows.length ? 'pending' : 'met'
    const reason = [...new Set(rows.filter(row => row.status !== 'met').map(row => row.reason))].slice(0, 5).join('；') || (status === 'met' ? '学分与已知修读要求已满足' : creditShort ? '学分尚未满足要求' : '缺少可确认的条件')
    return [category.id, { status, reason }]
  }))
}

export function flattenRuleEvaluation(node: RuleEvaluation, path: string[] = []): Array<{ path: string; status: RuleStatus; actual: number | null; required: number | null; unit: string; explanation: string }> {
  const labels = [...path, node.label]
  return [{ path: labels.join(' / '), status: node.status, actual: node.actual, required: node.required, unit: node.unit, explanation: node.explanation }, ...node.children.flatMap(child => flattenRuleEvaluation(child, labels))]
}
