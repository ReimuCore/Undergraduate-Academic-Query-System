import type {
  AuditReport,
  AuditRisk,
  AuditRuleResult,
  CategoryProgress,
  CourseAttempt,
  CourseCheckItem,
  CurriculumPlan,
  GraduationRule,
  RelatedAttemptInfo,
  RuleStatus,
  StudentProfile,
} from '@/types'
import { createId } from '@/utils/id'
import { formatNow } from '@/utils/format'
import { isImportedPlan } from './imports/personalState'
import { effectiveCourseAttempts, groupAttempts } from './transcript'
import { evaluateStructuredPlan, structuredCategoryStates } from './structuredAudit'

export interface AuditInput {
  student: StudentProfile
  attempts: CourseAttempt[]
  plan: CurriculumPlan
  recordsVersion: number
  generatedAt?: string
  reportId?: string
}

interface CountedCredit {
  courseId: string
  credits: number
  attempt: CourseAttempt
}

/** 仅累计通过且已认定的课程；同课去重，未支持的规则保持 pending。 */
export function calculateAudit(input: AuditInput): AuditReport {
  input = { ...input, attempts: effectiveCourseAttempts(input.attempts, input.plan) }
  if (input.plan.structured) return calculateStructuredAudit(input)
  const { attempts, plan } = input
  const counted = collectCountedCredits(attempts, plan)
  const ruleResults = plan.rules.map((rule) => evaluateRule(rule, plan, attempts, counted))
  const categoryProgress = plan.categories.map((category) =>
    buildCategoryProgress(category, plan, attempts, counted, ruleResults),
  )
  const risks = buildRisks(ruleResults, attempts)
  const recognizedCredits = categoryProgress
    .filter((item) => item.countsTowardTotal)
    .reduce((sum, item) => sum + item.recognizedCredits, 0)
  const requiredCredits = categoryProgress
    .filter((item) => item.countsTowardTotal)
    .reduce((sum, item) => sum + (item.requiredCredits ?? 0), 0)
  const pendingCredits = categoryProgress.reduce((sum, item) => sum + item.pendingCredits, 0)

  return {
    id: input.reportId ?? createId('report'),
    planId: plan.id,
    planName: plan.name,
    planVersion: plan.version,
    recordsVersion: input.recordsVersion,
    generatedAt: input.generatedAt ?? formatNow(),
    stale: false,
    ruleResults,
    categoryProgress,
    risks,
    summary: {
      metCount: ruleResults.filter((rule) => rule.status === 'met').length,
      unmetCount: ruleResults.filter((rule) => rule.status === 'unmet').length,
      pendingCount: ruleResults.filter((rule) => rule.status === 'pending').length,
      recognizedCredits,
      requiredCredits,
      pendingCredits,
      pendingRecognitionCount: attempts.filter((attempt) => attempt.recognitionStatus === 'pending').length,
    },
  }
}

function calculateStructuredAudit(input: AuditInput): AuditReport {
  const { plan, attempts } = input, evaluated = evaluateStructuredPlan(plan, attempts), counted = collectCountedCredits(attempts, plan)
  const ruleResults: AuditRuleResult[] = plan.rules.map(rule => {
    if (!rule.expression) return evaluateRule(rule, plan, attempts, counted)
    const evaluation = evaluated.evaluations.get(rule.id)!
    return {
      ruleId: rule.id, categoryId: rule.categoryId, categoryName: plan.categories.find(category => category.id === rule.categoryId)?.name ?? '培养要求',
      name: rule.name, ruleType: 'expression', status: evaluation.status, requiredValue: evaluation.required ?? 0, actualValue: evaluation.actual ?? 0,
      gapValue: Math.max(0, (evaluation.required ?? 0) - (evaluation.actual ?? 0)), unit: evaluation.unit, explanation: evaluation.explanation,
      evaluation, sourceId: rule.sourceId, courseChecks: [], relatedAttempts: attempts.filter(attempt => attempt.recognizedCourseId && evaluation.courseIds.includes(attempt.recognizedCourseId)).map(attempt => describeAttempt(attempt, counted)),
    }
  })
  const review = [...plan.structured!.issues.map(issue => issue.message)]
  const nameMatches = new Set(attempts.filter(row => row.codeMismatchPending).map(row => row.courseCode))
  if (nameMatches.size) review.push(nameMatches.size + ' 门同名异码课程待确认，当前按自动对应关系试算，点击课程名后的黄色圆点确认')
  if (plan.totalCreditsKnown === false) review.push('原文毕业总学分尚未确定')
  if (plan.courses.some(course => course.creditsKnown === false)) review.push('部分课程的原文学分尚未确定')
  if (evaluated.transfersPending) review.push('跨方向抵用需先确认所选方向，存在多种抵用去向时需人工核对')
  const categoryReview = [...new Set(attempts.filter(row => row.classificationReview).map(row => row.courseCode))]
  if (categoryReview.length) review.push(categoryReview.length + ' 门通识课已计入总学分，具体子模块仍待核对')
  if (review.length || !ruleResults.length) ruleResults.push({
    ruleId: 'llm:data-review', categoryId: plan.rootCategoryId ?? '', categoryName: '培养方案', name: '培养方案待核对事项', ruleType: 'unsupported', status: 'pending', requiredValue: 0, actualValue: 0, gapValue: 0, unit: 'none',
    explanation: review.join('；') || '尚未识别到可审核的主修要求', courseChecks: [], relatedAttempts: [], sourceId: '',
  })
  const categoryStates = structuredCategoryStates(plan, evaluated, ruleResults)
  const categoryProgress: CategoryProgress[] = plan.categories.map(category => {
    const earned = evaluated.categoryCredits.get(category.id) ?? 0, state = categoryStates.get(category.id)!
    return { categoryId: category.id, name: category.name, requiredCredits: category.requiredCredits, recognizedCredits: earned, pendingCredits: sumPendingCredits(plan, attempts, category.id), countsTowardTotal: category.countsTowardTotal,
      status: state.status, statusReason: state.reason, showCreditValues: category.showCreditValues, childOperator: category.childOperator }
  })
  return {
    id: input.reportId ?? createId('report'), planId: plan.id, planName: plan.name, planVersion: plan.version, recordsVersion: input.recordsVersion,
    generatedAt: input.generatedAt ?? formatNow(), stale: false, ruleResults, categoryProgress, risks: buildRisks(ruleResults, attempts),
    summary: { metCount: ruleResults.filter(rule => rule.status === 'met').length, unmetCount: ruleResults.filter(rule => rule.status === 'unmet').length, pendingCount: ruleResults.filter(rule => rule.status === 'pending').length,
      recognizedCredits: evaluated.graduationCredits, requiredCredits: plan.totalRequiredCredits, pendingCredits: 0, pendingRecognitionCount: new Set(attempts.filter(attempt => attempt.recognitionStatus === 'pending' || attempt.codeMismatchPending).map(attempt => attempt.courseCode)).size },
  }
}

/** 同一认定课程只采用最高分记录的学分，历史修读记录保持完整。 */
export function collectCountedCredits(attempts: CourseAttempt[], plan?: CurriculumPlan) {
  const counted = new Map<string, CountedCredit>()
  for (const group of groupAttempts(effectiveCourseAttempts(attempts, plan).filter(row => row.recognizedCourseId != null))) {
    const attempt = group.best
    if (!attempt || group.comparisonPending) continue
    if (!isCounted(attempt) || !attempt.recognizedCourseId) continue
    counted.set(attempt.recognizedCourseId, {
      courseId: attempt.recognizedCourseId,
      credits: attempt.recognizedCredits,
      attempt,
    })
  }
  return counted
}

function isCounted(attempt: CourseAttempt) {
  return attempt.outcome === 'passed'
    && attempt.recognitionStatus === 'recognized'
    && Boolean(attempt.recognizedCourseId)
    && attempt.recognizedCredits >= 0
}

function evaluateRule(
  rule: GraduationRule,
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  counted: Map<string, CountedCredit>,
): AuditRuleResult {
  const category = plan.categories.find((item) => item.id === rule.categoryId)
  const base = {
    ruleId: rule.id,
    categoryId: rule.categoryId,
    categoryName: category?.name ?? '未分类',
    name: rule.name,
    ruleType: rule.type,
    sourceId: rule.sourceId,
  }

  if (rule.type === 'unsupported') {
    return {
      ...base,
      status: 'pending',
      requiredValue: rule.requiredValue,
      actualValue: 0,
      gapValue: 0,
      unit: 'none',
      explanation: rule.unsupportedReason || '当前演示计算器未实现该规则，保留为待确认，不自动判定通过或未通过。',
      relatedAttempts: [],
      courseChecks: [],
    }
  }

  if (rule.type === 'required_courses') {
    return evaluateRequiredCourses(rule, plan, attempts, counted, base)
  }

  if (rule.type === 'min_courses') {
    return evaluateMinCourses(rule, plan, attempts, counted, base)
  }

  return evaluateCredits(rule, plan, attempts, counted, base)
}

function evaluateCredits(
  rule: GraduationRule,
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  counted: Map<string, CountedCredit>,
  base: Omit<AuditRuleResult, 'status' | 'requiredValue' | 'actualValue' | 'gapValue' | 'unit' | 'explanation' | 'relatedAttempts' | 'courseChecks'>,
): AuditRuleResult {
  const actual = sumCountedCredits(plan, counted, rule.categoryId)
  const pending = sumPendingCredits(plan, attempts, rule.categoryId)
  const gap = Math.max(0, rule.requiredValue - actual)
  const relatedAttempts = attemptsInCategory(plan, attempts, rule.categoryId).map((attempt) =>
    describeAttempt(attempt, counted),
  )
  let explanation = gap === 0
    ? `已认定 ${actual} 学分，达到最低 ${rule.requiredValue} 学分。`
    : `已认定 ${actual} 学分，最低要求 ${rule.requiredValue} 学分，还差 ${gap} 学分。`
  if (pending > 0) {
    explanation += `另有 ${pending} 学分待确认，未计入已认定学分。`
  }
  const skipped = relatedAttempts.filter((item) => item.countedCredits === 0 && item.recognitionStatus !== 'recognized')
  if (skipped.length > 0) {
    explanation += `未计入记录：${skipped.map((item) => `${item.courseName}（${item.reason}）`).join('；')}。`
  }
  return {
    ...base,
    status: gap === 0 ? 'met' : 'unmet',
    requiredValue: rule.requiredValue,
    actualValue: actual,
    gapValue: gap,
    unit: 'credit',
    explanation,
    relatedAttempts,
    courseChecks: [],
  }
}

function evaluateRequiredCourses(
  rule: GraduationRule,
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  counted: Map<string, CountedCredit>,
  base: Omit<AuditRuleResult, 'status' | 'requiredValue' | 'actualValue' | 'gapValue' | 'unit' | 'explanation' | 'relatedAttempts' | 'courseChecks'>,
): AuditRuleResult {
  const courseChecks: CourseCheckItem[] = []
  const relatedIds = new Set<string>()
  for (const courseId of rule.courseIds) {
    const course = plan.courses.find((item) => item.id === courseId)
    if (!course) continue
    const related = attempts.filter((attempt) =>
      attempt.recognizedCourseId === course.id || attempt.courseCode === course.code,
    )
    related.forEach((attempt) => relatedIds.add(attempt.id))
    const grant = counted.get(course.id)
    if (grant) {
      courseChecks.push({
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'completed',
        detail: `已通过并认定 ${grant.credits} 学分`,
      })
      continue
    }
    const pending = related.find((attempt) => attempt.recognitionStatus === 'pending'
      || (isImportedPlan(plan) && attempt.recognitionStatus !== 'excluded' && attempt.outcome === 'pending_grade'))
    const failed = related.find((attempt) => attempt.outcome === 'failed')
    if (pending) {
      courseChecks.push({
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'pending',
        detail: pending.reason || '存在待确认修读，不能判定为已完成或未完成',
      })
    } else if (failed) {
      courseChecks.push({
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'missing',
        detail: '已修读但未通过，最高成绩 ' + (failed.maximumGrade ?? '-') + '；未认定学分',
      })
    } else {
      courseChecks.push({
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'missing',
        detail: '尚未修读',
      })
    }
  }

  const completed = courseChecks.filter((item) => item.state === 'completed')
  const missing = courseChecks.filter((item) => item.state === 'missing')
  const pending = courseChecks.filter((item) => item.state === 'pending')
  let status: RuleStatus = 'met'
  if (missing.length > 0) status = 'unmet'
  else if (pending.length > 0) status = 'pending'

  let explanation = `指定课程 ${courseChecks.length} 门，已认定完成 ${completed.length} 门`
  if (completed.length > 0) explanation += `（${completed.map((item) => item.name).join('、')}）`
  explanation += '。'
  if (missing.length > 0) {
    explanation += `未完成：${missing.map((item) => `${item.name}（${item.detail}）`).join('、')}。`
  }
  if (pending.length > 0) {
    explanation += `待确认：${pending.map((item) => `${item.name}（${item.detail}）`).join('、')}。这些课程不会被直接判定为通过。`
  }
  if (status === 'unmet') explanation += '因此本项要求当前未满足。'
  else if (status === 'pending') explanation += '在核实前，本项保持待确认。'
  else explanation += '指定课程均已认定完成。'

  const relatedAttempts = attempts
    .filter((attempt) => relatedIds.has(attempt.id))
    .map((attempt) => describeAttempt(attempt, counted))

  return {
    ...base,
    status,
    requiredValue: courseChecks.length,
    actualValue: completed.length,
    gapValue: Math.max(0, courseChecks.length - completed.length),
    unit: 'course',
    explanation,
    relatedAttempts,
    courseChecks,
  }
}

function evaluateMinCourses(
  rule: GraduationRule,
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  counted: Map<string, CountedCredit>,
  base: Omit<AuditRuleResult, 'status' | 'requiredValue' | 'actualValue' | 'gapValue' | 'unit' | 'explanation' | 'relatedAttempts' | 'courseChecks'>,
): AuditRuleResult {
  const actual = [...counted.values()].filter((item) => {
    const course = plan.courses.find((planCourse) => planCourse.id === item.courseId)
    if (!course || course.categoryId !== rule.categoryId) return false
    if (rule.groupId && course.groupId !== rule.groupId) return false
    return true
  }).length
  const gap = Math.max(0, rule.requiredValue - actual)
  const pendingCodes = new Set(
    attemptsInCategory(plan, attempts, rule.categoryId)
      .filter((attempt) => attempt.recognitionStatus === 'pending')
      .map((attempt) => attempt.courseCode),
  )
  let explanation = gap === 0
    ? `已认定 ${actual} 门，达到最低 ${rule.requiredValue} 门。`
    : `已认定 ${actual} 门，最低要求 ${rule.requiredValue} 门，还差 ${gap} 门。`
  if (pendingCodes.size > 0) {
    explanation += `另有 ${pendingCodes.size} 门待确认，不计入当前门数。`
    if (gap - pendingCodes.size > 0) {
      explanation += `即使这些待确认记录随后全部认定，仍至少还差 ${gap - pendingCodes.size} 门。`
    }
  }
  return {
    ...base,
    status: gap === 0 ? 'met' : 'unmet',
    requiredValue: rule.requiredValue,
    actualValue: actual,
    gapValue: gap,
    unit: 'course',
    explanation,
    relatedAttempts: attemptsInCategory(plan, attempts, rule.categoryId).map((attempt) =>
      describeAttempt(attempt, counted),
    ),
    courseChecks: [],
  }
}

function buildCategoryProgress(
  category: CurriculumPlan['categories'][number],
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  counted: Map<string, CountedCredit>,
  ruleResults: AuditRuleResult[],
): CategoryProgress {
  const rules = ruleResults.filter((rule) => rule.categoryId === category.id)
  let status: RuleStatus = 'met'
  if (rules.some((rule) => rule.status === 'unmet')) status = 'unmet'
  else if (rules.some((rule) => rule.status === 'pending') || rules.length === 0) status = 'pending'

  const recognizedCredits = sumCountedCredits(plan, counted, category.id)
  const pendingCredits = sumPendingCredits(plan, attempts, category.id)
  const reasons: string[] = []
  for (const rule of rules.filter((item) => item.status === 'unmet')) {
    if (rule.ruleType === 'credits') reasons.push(`学分还差 ${rule.gapValue}`)
    else if (rule.ruleType === 'min_courses') reasons.push(`门数还差 ${rule.gapValue} 门`)
    else if (rule.ruleType === 'required_courses') reasons.push('指定课程未完成')
    else reasons.push(rule.name)
  }
  for (const rule of rules.filter((item) => item.status === 'pending')) {
    reasons.push(`${rule.name}待确认`)
  }
  if (pendingCredits > 0) reasons.push(`另有 ${pendingCredits} 学分待确认`)
  if (reasons.length === 0) reasons.push(category.countsTowardTotal ? '当前类别规则已满足' : '当前没有未完成规则')

  return {
    categoryId: category.id,
    name: category.name,
    requiredCredits: category.requiredCredits,
    recognizedCredits,
    pendingCredits,
    countsTowardTotal: category.countsTowardTotal,
    status,
    statusReason: reasons.join('，'),
  }
}

function buildRisks(ruleResults: AuditRuleResult[], attempts: CourseAttempt[]) {
  const risks: AuditRisk[] = []
  for (const rule of ruleResults) {
    if (rule.status === 'met') continue
    const priority = rule.status === 'pending' ? 4 : rule.ruleType === 'required_courses' ? 1 : 2
    risks.push({
      id: `risk-${rule.ruleId}`,
      title: rule.status === 'pending' ? `${rule.name}需要核实` : rule.name,
      reason: rule.explanation,
      relatedLabel: `${rule.categoryName} / ${rule.name}`,
      suggestion: rule.status === 'pending'
        ? '查看规则依据。补充材料或调整规则后，重新执行审核才会更新结论。'
        : '查看培养方案中的对应规则，补修或调整成绩后重新执行审核。',
      action: { type: 'rule', ruleId: rule.ruleId, categoryId: rule.categoryId },
      priority,
      status: rule.status,
    })
  }
  for (const attempt of attempts.filter((item) => item.recognitionStatus === 'pending')) {
    risks.push({
      id: `risk-${attempt.id}`,
      title: `课程认定待核实：${attempt.courseName}`,
      reason: attempt.reason || '该修读记录尚未完成认定，不计入已认定学分。',
      relatedLabel: `${attempt.courseCode} ${attempt.courseName}（${attempt.semester}）`,
      suggestion: '打开学业档案核对该课程的认定关系或成绩，然后重新执行审核。',
      action: { type: 'record', courseCode: attempt.courseCode },
      priority: 3,
      status: 'pending',
    })
  }
  return risks.sort((left, right) => left.priority - right.priority || left.title.localeCompare(right.title, 'zh'))
}

function sumCountedCredits(plan: CurriculumPlan, counted: Map<string, CountedCredit>, categoryId: string): number {
  const childIds = isImportedPlan(plan) ? plan.categories.filter((item) => item.parentId === categoryId).map((item) => item.id) : []
  return directCountedCredits(plan, counted, categoryId) + childIds.reduce((total, child) => total + sumCountedCredits(plan, counted, child), 0)
}

function directCountedCredits(plan: CurriculumPlan, counted: Map<string, CountedCredit>, categoryId: string) {
  let sum = 0
  for (const item of counted.values()) {
    const course = plan.courses.find((planCourse) => planCourse.id === item.courseId)
    if (course?.categoryId === categoryId) sum += item.credits
  }
  return sum
}

function sumPendingCredits(plan: CurriculumPlan, attempts: CourseAttempt[], categoryId: string) {
  return groupAttempts(attemptsInCategory(plan, attempts, categoryId).filter(attempt => attempt.recognitionStatus === 'pending'))
    .reduce((sum, group) => sum + (!group.comparisonPending ? group.best?.originalCredits ?? 0 : 0), 0)
}

function attemptsInCategory(plan: CurriculumPlan, attempts: CourseAttempt[], categoryId: string) {
  return attempts.filter((attempt) => resolveCategoryId(plan, attempt) === categoryId)
}

function resolveCategoryId(plan: CurriculumPlan, attempt: CourseAttempt) {
  if (attempt.recognizedCourseId) {
    const course = plan.courses.find((item) => item.id === attempt.recognizedCourseId)
    if (course) return course.categoryId
  }
  return attempt.categoryId
}

function describeAttempt(attempt: CourseAttempt, counted: Map<string, CountedCredit>): RelatedAttemptInfo {
  const grant = attempt.recognizedCourseId ? counted.get(attempt.recognizedCourseId) : undefined
  const countedHere = grant?.attempt.id === attempt.id
  let reason = attempt.reason
  if (countedHere) {
    reason = attempt.reason ? `已计入毕业学分。${attempt.reason}` : '已计入毕业学分'
  } else if (grant && attempt.recognitionStatus === 'recognized' && attempt.outcome === 'passed') {
    reason = '同一认定课程只计一次学分，本条不重复计入'
  } else if (!reason) {
    reason = attempt.recognitionStatus === 'pending' ? '待确认，不计入已认定学分' : '未计入已认定学分'
  }
  return {
    attemptId: attempt.id,
    courseCode: attempt.courseCode,
    courseName: attempt.courseName,
    semester: attempt.semester,
    gradeDisplay: attempt.gradeDisplay,
    outcome: attempt.outcome,
    recognitionStatus: attempt.recognitionStatus,
    countedCredits: countedHere ? grant.credits : 0,
    reason,
  }
}
