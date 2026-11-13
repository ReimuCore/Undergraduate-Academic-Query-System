import type {
  AppState,
  AttemptOutcome,
  AuditReport,
  AuditRisk,
  AuditRuleResult,
  CategoryProgress,
  CourseAttempt,
  CourseCategory,
  CourseCheckItem,
  CourseKind,
  CurriculumPlan,
  GraduationRule,
  PlanCourse,
  RelatedAttemptInfo,
  RuleStatus,
  ScoreValue,
  SourceReference,
} from '@/types'
import { calculatePassedAverage } from '@/services/scoreStats'
import { SCHEMA_VERSION } from '@/types'
import { cloneData } from '@/utils/clone'
import { formatAcademicTerm, formatScore } from '@/utils/format'
import curriculumPlanFile from './academic/curriculum-plan.json'
import studentRecordsFile from './academic/student-records.json'

interface RawGroup {
  id: string
  name: string
  parentId: string | null
  requiredCredits: number | null
  sourceEarnedCredits: number | null
  sourceMissingCredits: number | null
  childOperator: 'AND' | 'OR' | null
  sourceIndicator: string | null
  childIds: string[]
  courseRowIds: string[]
  nodeKind?: string
  showCreditValues?: boolean
}

interface RawCourse {
  id: string
  courseCode: string
  courseName: string
  credits: number
  requirementGroupId: string
  sourceCourseCategory: string | null
  courseNature: string | null
  studyStatus: 'passed' | 'failed' | 'not_taken' | 'studying'
  studyStatusSource: string
  gradeAcademicYear: string | null
  gradeSemester: number | null
  maximumGrade: ScoreValue
  gradePoint: number | null
  grade: ScoreValue
  makeupGrade: ScoreValue
  retakeGrade: ScoreValue
  suggestedAcademicYear: string | null
  suggestedSemester: number | null
  recordKind: string
  requirementGroupPath: string[]
}

interface RawDataset {
  studentProfile: {
    id: string
    name: string
    studentNumber: string
    institution: string
    major: string | null
    enrollmentYear: number | null
    selectedPlanId: string
  }
  curriculumPlan: {
    id: string
    name: string
    major: string | null
    version: string | null
    applicableEnrollmentYear: number | null
    applicabilityNote?: string
    totalRequiredCredits: number
  }
  sourceOverview: {
    gpa: number
    planCourseCount: number
    passedCourseCount: number
    failedCourseCount: number
    notTakenCourseCount: number
    studyingCourseCount: number
    classroom: { requiredCredits: number; earnedCredits: number; missingCredits: number }
    practical: { requiredCredits: number; earnedCredits: number; missingCredits: number }
  }
  requirementGroups: RawGroup[]
  courseRecords: RawCourse[]
  candidateCourseMappings: Array<{
    id: string
    courseCodes: string[]
    status: string
    reason: string
  }>
  dataQualityIssues: Array<{
    id: string
    groupId?: string
    severity: string
    explanation: string
  }>
  derivedSummary: {
    totalRequiredCredits: number
    totalEarnedCredits: number
    totalMissingCredits: number
    derivation: string
    catalogEntryCount: number
    nonCatalogOnlyRowCount: number
    countsFromTranscribedRows: { passed: number; failed: number; not_taken: number; studying: number }
    cannotInferRemainingCountReason: string
  }
  auditSnapshot: {
    snapshotId: string
    generatedAt: string
    ruleCountUnavailableReason: string
    keyFindings: Array<{ id: string; groupId: string; message: string; courseCodes?: string[] }>
  }
  provenance: { snapshotAt: string }
}

const dataset = mergeAcademicFiles()

function mergeAcademicFiles(): RawDataset {
  const grades = new Map(studentRecordsFile.grades.map((row) => [row.id, row]))
  const courseRecords = curriculumPlanFile.courses.map((course) => {
    const grade = grades.get(course.id)
    if (!grade || grade.courseCode !== course.courseCode) {
      throw new Error(`课程 ${course.courseCode} 缺少对应的个人成绩`)
    }
    return { ...course, ...grade }
  })
  if (courseRecords.length !== grades.size) {
    throw new Error('培养方案课程与个人成绩条数不一致')
  }
  return {
    studentProfile: studentRecordsFile.studentProfile,
    curriculumPlan: curriculumPlanFile.curriculumPlan,
    sourceOverview: studentRecordsFile.sourceOverview,
    requirementGroups: curriculumPlanFile.requirementGroups,
    courseRecords,
    candidateCourseMappings: studentRecordsFile.candidateCourseMappings,
    dataQualityIssues: studentRecordsFile.dataQualityIssues,
    derivedSummary: studentRecordsFile.derivedSummary,
    auditSnapshot: studentRecordsFile.auditSnapshot,
    provenance: studentRecordsFile.provenance,
  } as RawDataset
}
const SOURCE_ID = 'src-snapshot'
const indicatorText: Record<string, string> = {
  credits_met: '学分已满',
  credits_exceeded: '学分超出',
  credits_insufficient: '学分未满',
  node_not_passed: '节点未过',
  information_missing: '缺少独立信息',
}

function indicatorStatus(indicator: string | null): RuleStatus {
  if (indicator === 'credits_met' || indicator === 'credits_exceeded') return 'met'
  if (indicator === 'credits_insufficient' || indicator === 'node_not_passed') return 'unmet'
  return 'pending'
}

function roundCredit(value: number) {
  return Math.round(value * 10) / 10
}

function courseKind(nature: string | null): CourseKind {
  return nature === '必修' ? 'required' : 'elective'
}

function outcomeOf(status: RawCourse['studyStatus']): AttemptOutcome {
  if (status === 'passed') return 'passed'
  if (status === 'failed') return 'failed'
  return 'in_progress'
}

function scoreText(value: ScoreValue) {
  return formatScore(value)
}

function groupById(id: string) {
  return dataset.requirementGroups.find((group) => group.id === id) ?? null
}

function childrenOf(id: string) {
  return dataset.requirementGroups.filter((group) => group.parentId === id)
}

function isLeaf(id: string) {
  return childrenOf(id).length === 0
}

function blankSnapshot(attempt?: CourseAttempt): Pick<
  CourseAttempt,
  | 'maximumGrade'
  | 'grade'
  | 'makeupGrade'
  | 'retakeGrade'
  | 'gradePoint'
  | 'gradeAcademicYear'
  | 'gradeSemester'
  | 'suggestedAcademicYear'
  | 'suggestedSemester'
  | 'sourceCourseCategory'
  | 'courseNature'
  | 'studyStatusSource'
  | 'requirementGroupPath'
> {
  return {
    maximumGrade: attempt?.maximumGrade ?? null,
    grade: attempt?.grade ?? null,
    makeupGrade: attempt?.makeupGrade ?? null,
    retakeGrade: attempt?.retakeGrade ?? null,
    gradePoint: attempt?.gradePoint ?? null,
    gradeAcademicYear: attempt?.gradeAcademicYear ?? null,
    gradeSemester: attempt?.gradeSemester ?? null,
    suggestedAcademicYear: attempt?.suggestedAcademicYear ?? null,
    suggestedSemester: attempt?.suggestedSemester ?? null,
    sourceCourseCategory: attempt?.sourceCourseCategory ?? null,
    courseNature: attempt?.courseNature ?? null,
    studyStatusSource: attempt?.studyStatusSource ?? null,
    requirementGroupPath: attempt?.requirementGroupPath ?? [],
  }
}

export function snapshotFieldsOf(attempt: CourseAttempt | null | undefined) {
  return blankSnapshot(attempt ?? undefined)
}

/** 快照中的候选对应关系。重新审核后报告风险会换成计算结果，这里仍保留原始对应。 */
export function candidateCourseMappings() {
  return dataset.candidateCourseMappings.map((mapping) => ({
    id: mapping.id,
    courseCodes: mapping.courseCodes,
    reason: mapping.reason,
  }))
}

function toAttempt(row: RawCourse): CourseAttempt {
  const gradeTerm = formatAcademicTerm(row.gradeAcademicYear, row.gradeSemester)
  return {
    id: row.id,
    courseCode: row.courseCode,
    courseName: row.courseName,
    originalCredits: row.credits,
    semester: gradeTerm,
    gradeDisplay: row.grade === null || row.grade === undefined ? '' : String(row.grade),
    outcome: outcomeOf(row.studyStatus),
    recognitionStatus: 'unspecified',
    recognizedCourseId: null,
    recognizedCredits: 0,
    reason: '',
    source: '学业情况查询',
    categoryId: row.requirementGroupId,
    maximumGrade: row.maximumGrade,
    grade: row.grade,
    makeupGrade: row.makeupGrade,
    retakeGrade: row.retakeGrade,
    gradePoint: row.gradePoint,
    gradeAcademicYear: row.gradeAcademicYear,
    gradeSemester: row.gradeSemester,
    suggestedAcademicYear: row.suggestedAcademicYear,
    suggestedSemester: row.suggestedSemester,
    sourceCourseCategory: row.sourceCourseCategory,
    courseNature: row.courseNature,
    studyStatusSource: row.studyStatusSource,
    requirementGroupPath: row.requirementGroupPath,
  }
}

export function buildAttempts() {
  return dataset.courseRecords.filter((row) => row.recordKind === 'course_summary').map(toAttempt)
}

function buildCourses(): PlanCourse[] {
  return dataset.courseRecords.map((row) => ({
    id: row.id,
    code: row.courseCode,
    name: row.courseName,
    credits: row.credits,
    suggestedSemester: formatAcademicTerm(row.suggestedAcademicYear, row.suggestedSemester),
    courseType: courseKind(row.courseNature),
    categoryId: row.requirementGroupId,
    groupId: null,
    sourceCourseCategory: row.sourceCourseCategory,
    studyStatus: row.studyStatus,
    courseNatureLabel: row.courseNature,
  }))
}

function creditText(value: number | null) {
  return value == null ? '' : `${value} 学分`
}

function buildCategories(): CourseCategory[] {
  return dataset.requirementGroups.map((group) => {
    const showCredits = group.showCreditValues === true
    const indicator = group.sourceIndicator ? indicatorText[group.sourceIndicator] ?? group.sourceIndicator : ''
    const description = showCredits
      ? [`要求 ${creditText(group.requiredCredits)}`, `已获 ${creditText(group.sourceEarnedCredits)}`]
      : []
    if (showCredits && group.sourceMissingCredits != null) description.push(`未获 ${group.sourceMissingCredits} 学分`)
    if (showCredits && indicator) description.push(indicator)
    if (group.id === 'innovation_information') description.push('活动认定待核实')
    return {
      id: group.id,
      name: group.name,
      parentId: group.parentId,
      requiredCredits: group.requiredCredits,
      countsTowardTotal: group.id === 'classroom' || group.id === 'practical',
      description: description.join('，'),
      showCreditValues: showCredits,
      sourceEarnedCredits: group.sourceEarnedCredits,
      sourceMissingCredits: group.sourceMissingCredits,
      childOperator: group.childOperator,
      sourceIndicator: group.sourceIndicator,
    }
  })
}

function buildRules(categories: CourseCategory[], courses: PlanCourse[]): GraduationRule[] {
  const rules: GraduationRule[] = categories.map((category) => {
    const leafCourses = courses.filter((course) => course.categoryId === category.id)
    const unsupported = category.requiredCredits == null || category.sourceIndicator === 'information_missing'
    return {
      id: `node-${category.id}`,
      categoryId: category.id,
      name: category.name,
      type: unsupported ? 'unsupported' : 'credits',
      requiredValue: category.requiredCredits ?? 0,
      unit: category.requiredCredits == null ? 'none' : 'credit',
      description: category.description,
      courseIds: leafCourses.map((course) => course.id),
      groupId: null,
      sourceId: SOURCE_ID,
      unsupportedReason: '',
    } satisfies GraduationRule
  })
  rules.push({
    id: 'issue-classroom-gap',
    categoryId: 'classroom',
    name: '课堂教学要求与子类合计不一致',
    type: 'unsupported',
    requiredValue: 8,
    unit: 'credit',
    description: '课堂教学要求 147.5，直属子类合计 139.5。',
    courseIds: [],
    groupId: null,
    sourceId: SOURCE_ID,
    unsupportedReason: '',
  })
  rules.push({
    id: 'issue-mappings',
    categoryId: 'major',
    name: '同名不同代码的对应关系',
    type: 'unsupported',
    requiredValue: dataset.candidateCourseMappings.length,
    unit: 'course',
    description: `${dataset.candidateCourseMappings.length} 组对应关系未确认`,
    courseIds: [],
    groupId: null,
    sourceId: SOURCE_ID,
    unsupportedReason: '',
  })
  return rules
}

function buildSource(): SourceReference {
  return {
    id: SOURCE_ID,
    fileName: '学生学业情况查询（截图转录）',
    location: '页码未提供',
    excerpt: '学生学业情况查询页面转录，姓名与学号已匿名。',
    isDemo: true,
  }
}

function buildPlan(): CurriculumPlan {
  const categories = buildCategories()
  const courses = buildCourses()
  return {
    id: dataset.curriculumPlan.id,
    name: dataset.curriculumPlan.name,
    major: dataset.curriculumPlan.major ?? '',
    applicableYear: dataset.curriculumPlan.applicableEnrollmentYear == null ? '' : String(dataset.curriculumPlan.applicableEnrollmentYear),
    version: dataset.curriculumPlan.version ?? '',
    status: 'confirmed',
    totalRequiredCredits: dataset.derivedSummary.totalRequiredCredits,
    categories,
    groups: [],
    courses,
    rules: buildRules(categories, courses),
    sources: [buildSource()],
    updatedAt: '2026-11-12 12:41',
    note: `要求总学分 ${dataset.derivedSummary.totalRequiredCredits}。课堂教学 ${dataset.sourceOverview.classroom.requiredCredits}，实践教学 ${dataset.sourceOverview.practical.requiredCredits}。${dataset.curriculumPlan.applicabilityNote ?? ''}`,
    basedOnVersion: null,
  }
}

function studyingCredits(categoryId: string, attempts: CourseAttempt[], categories: CourseCategory[]): number {
  const category = categories.find((item) => item.id === categoryId)
  const children = categories.filter((item) => item.parentId === categoryId)
  if (children.length === 0) {
    return roundCredit(
      attempts
        .filter((attempt) => attempt.categoryId === categoryId && attempt.outcome === 'in_progress')
        .reduce((sum, attempt) => sum + attempt.originalCredits, 0),
    )
  }
  const childValues = children.map((child) => studyingCredits(child.id, attempts, categories))
  if (category?.childOperator === 'OR') return roundCredit(Math.max(...childValues, 0))
  return roundCredit(childValues.reduce((sum, value) => sum + value, 0))
}

interface NodeValue {
  earned: number
  pending: number
  status: RuleStatus
  reason: string
}

function rollup(categoryId: string, attempts: CourseAttempt[], categories: CourseCategory[]): NodeValue {
  const category = categories.find((item) => item.id === categoryId)
  const children = categories.filter((item) => item.parentId === categoryId)
  const pending = studyingCredits(categoryId, attempts, categories)
  if (!category) return { earned: 0, pending: 0, status: 'pending', reason: '找不到该节点。' }
  if (children.length === 0) {
    const earned = roundCredit(
      attempts
        .filter((attempt) => attempt.categoryId === categoryId && attempt.outcome === 'passed')
        .reduce((sum, attempt) => sum + attempt.originalCredits, 0),
    )
    return finishNode(category, earned, pending, [])
  }
  const childValues = children.map((child) => rollup(child.id, attempts, categories))
  if (category.childOperator === 'OR') {
    const earned = roundCredit(Math.max(...childValues.map((item) => item.earned), 0))
    const status: RuleStatus = childValues.some((item) => item.status === 'met')
      ? 'met'
      : childValues.every((item) => item.status === 'pending')
        ? 'pending'
        : 'unmet'
    return {
      earned,
      pending,
      status,
      reason: `已获 ${earned} 学分`,
    }
  }
  const earned = roundCredit(childValues.reduce((sum, item) => sum + item.earned, 0))
  return finishNode(category, earned, pending, childValues)
}

function finishNode(category: CourseCategory, earned: number, pending: number, children: NodeValue[]): NodeValue {
  if (category.sourceIndicator === 'information_missing' || category.requiredCredits == null) {
    return {
      earned,
      pending,
      status: 'pending',
      reason: '暂无学分要求',
    }
  }
  let status: RuleStatus = earned + 0.001 >= category.requiredCredits ? 'met' : 'unmet'
  if (children.some((item) => item.status === 'unmet')) status = 'unmet'
  else if (status === 'met' && children.some((item) => item.status === 'pending')) status = 'pending'
  const gap = roundCredit(Math.max(0, category.requiredCredits - earned))
  const fiveHistories = category.id === 'general_elective' && status === 'unmet' && earned + 0.001 >= category.requiredCredits
    ? '，五史课未完成'
    : ''
  return {
    earned,
    pending,
    status,
    reason: `已获 ${earned} / ${category.requiredCredits} 学分，差额 ${gap}${fiveHistories}`,
  }
}

function courseChecks(rule: GraduationRule, plan: CurriculumPlan, attempts: CourseAttempt[]): CourseCheckItem[] {
  if (!rule.id.startsWith('node-') || !isLeaf(rule.categoryId)) return []
  return rule.courseIds.flatMap((courseId): CourseCheckItem[] => {
    const course = plan.courses.find((item) => item.id === courseId)
    if (!course) return []
    const attempt = attempts.find((item) => item.id === course.id || item.courseCode === course.code)
    const scores = attempt
      ? `成绩 ${scoreText(attempt.grade)}，最大成绩 ${scoreText(attempt.maximumGrade)}，补考 ${scoreText(attempt.makeupGrade)}，重修 ${scoreText(attempt.retakeGrade)}`
      : ''
    if (!attempt) {
      return [{
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'missing' as const,
        detail: '未修',
      }]
    }
    if (attempt.outcome === 'passed') {
      return [{
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'completed' as const,
        detail: `已修。${scores}`,
      }]
    }
    if (attempt.outcome === 'in_progress') {
      return [{
        courseId: course.id,
        code: course.code,
        name: course.name,
        credits: course.credits,
        state: 'pending' as const,
        detail: '在修',
      }]
    }
    return [{
      courseId: course.id,
      code: course.code,
      name: course.name,
      credits: course.credits,
      state: 'missing' as const,
      detail: `未过。${scores}`,
    }]
  })
}

function relatedOf(attempts: CourseAttempt[], categoryId: string): RelatedAttemptInfo[] {
  return attempts
    .filter((attempt) => attempt.categoryId === categoryId)
    .map((attempt) => ({
      attemptId: attempt.id,
      courseCode: attempt.courseCode,
      courseName: attempt.courseName,
      semester: attempt.semester || '时间待核实',
      gradeDisplay: attempt.gradeDisplay || '—',
      outcome: attempt.outcome,
      recognitionStatus: attempt.recognitionStatus,
      countedCredits: attempt.outcome === 'passed' ? attempt.originalCredits : 0,
      reason: attempt.outcome === 'passed' ? '已修' : attempt.outcome === 'in_progress' ? '在修' : '未过',
    }))
}

function treeOrder(categories: CourseCategory[]) {
  const ordered: Array<{ category: CourseCategory; depth: number }> = []
  const visit = (parentId: string | null, depth: number) => {
    for (const category of categories.filter((item) => item.parentId === parentId)) {
      ordered.push({ category, depth })
      visit(category.id, depth + 1)
    }
  }
  visit(null, 0)
  return ordered
}

function progressFrom(
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  mode: 'source' | 'local',
): CategoryProgress[] {
  return treeOrder(plan.categories).map(({ category, depth }) => {
    const local = rollup(category.id, attempts, plan.categories)
    const earned = mode === 'source' ? (category.sourceEarnedCredits ?? 0) : local.earned
    const status = mode === 'source' ? indicatorStatus(category.sourceIndicator ?? null) : local.status
    const reason = mode === 'source' ? category.description : local.reason
    return {
      categoryId: category.id,
      name: category.name,
      requiredCredits: category.requiredCredits,
      recognizedCredits: earned,
      pendingCredits: local.pending,
      countsTowardTotal: category.countsTowardTotal,
      status,
      statusReason: reason,
      depth,
      childOperator: category.childOperator ?? null,
      showCreditValues: category.showCreditValues === true,
    }
  })
}

function nodeResults(
  plan: CurriculumPlan,
  attempts: CourseAttempt[],
  mode: 'source' | 'local',
): AuditRuleResult[] {
  return plan.rules.map((rule) => {
    const category = plan.categories.find((item) => item.id === rule.categoryId)
    if (rule.id === 'issue-classroom-gap' || rule.id === 'issue-mappings' || rule.type === 'unsupported' && !rule.id.startsWith('node-')) {
      return {
        ruleId: rule.id,
        categoryId: rule.categoryId,
        categoryName: category?.name ?? rule.name,
        name: rule.name,
        ruleType: rule.type,
        status: 'pending' as const,
        requiredValue: rule.requiredValue,
        actualValue: 0,
        gapValue: rule.requiredValue,
        unit: rule.unit,
        explanation: rule.description,
        relatedAttempts: [],
        courseChecks: rule.id === 'issue-mappings'
          ? dataset.candidateCourseMappings.map((mapping) => ({
            courseId: mapping.id,
            code: mapping.courseCodes.join(' / '),
            name: '未确认对应',
            credits: 0,
            state: 'pending' as const,
            detail: mapping.reason,
          }))
          : [],
        sourceId: rule.sourceId,
      }
    }
    const local = rollup(rule.categoryId, attempts, plan.categories)
    const earned = mode === 'source' ? (category?.sourceEarnedCredits ?? 0) : local.earned
    const status = mode === 'source' ? indicatorStatus(category?.sourceIndicator ?? null) : local.status
    const required = category?.requiredCredits
    const gap = mode === 'source'
      ? (category?.sourceMissingCredits ?? 0)
      : required == null
        ? 0
        : roundCredit(Math.max(0, required - earned))
    return {
      ruleId: rule.id,
      categoryId: rule.categoryId,
      categoryName: category?.name ?? rule.name,
      name: rule.name,
      ruleType: rule.type,
      status,
      requiredValue: required ?? 0,
      actualValue: earned,
      gapValue: gap,
      unit: required == null ? 'none' : 'credit',
      explanation: mode === 'source' ? (category?.description ?? rule.description) : local.reason,
      relatedAttempts: relatedOf(attempts, rule.categoryId),
      courseChecks: courseChecks(rule, plan, attempts),
      sourceId: rule.sourceId,
    }
  })
}

function buildRisks(): AuditRisk[] {
  const findings: AuditRisk[] = dataset.auditSnapshot.keyFindings.map((finding, index) => ({
    id: finding.id,
    title: finding.message,
    reason: groupById(finding.groupId)?.name ?? '',
    relatedLabel: finding.courseCodes?.join('、') || groupById(finding.groupId)?.name || finding.groupId,
    suggestion: '查看详情',
    action: { type: 'rule', ruleId: `node-${finding.groupId}`, categoryId: finding.groupId },
    priority: index + 1,
    status: 'unmet',
  }))
  const issueTitle: Record<string, string> = {
    'dq-01': '课堂教学要求 147.5，直属子类合计 139.5',
    'dq-02': '通识选修学分已满，五史课未完成',
    'dq-03': '方向选修为或关系，尚未选定方向',
    'dq-08': '创新创业情况尚无数据',
  }
  const issues: AuditRisk[] = dataset.dataQualityIssues.flatMap((issue, index) => {
    const title = issueTitle[issue.id]
    if (!title) return []
    return [{
    id: issue.id,
    title,
    reason: issue.groupId ? (groupById(issue.groupId)?.name ?? '') : '',
    relatedLabel: issue.groupId ? (groupById(issue.groupId)?.name ?? issue.groupId) : '整份快照',
    suggestion: '查看详情',
    action: { type: 'rule', ruleId: issue.groupId ? `node-${issue.groupId}` : 'node-major', categoryId: issue.groupId ?? 'major' },
    priority: 20 + index,
    status: 'pending',
    }]
  })
  const mappings: AuditRisk[] = dataset.candidateCourseMappings.map((mapping, index) => ({
    id: mapping.id,
    title: `${mapping.courseCodes.join(' / ')} 对应关系未确认`,
    reason: mapping.reason,
    relatedLabel: mapping.courseCodes.join('、'),
    suggestion: '查看课程',
    action: { type: 'record', courseCode: mapping.courseCodes[0] ?? '' },
    priority: 40 + index,
    status: 'pending',
  }))
  return [...findings, ...issues, ...mappings]
}

function courseCounts(attempts: CourseAttempt[], courses: PlanCourse[]) {
  const notTaken = courses.filter((course) => course.studyStatus === 'not_taken' && !attempts.some((attempt) => attempt.courseCode === course.code)).length
  return {
    catalog: courses.length,
    passed: attempts.filter((attempt) => attempt.outcome === 'passed').length,
    failed: attempts.filter((attempt) => attempt.outcome === 'failed').length,
    notTaken,
    studying: attempts.filter((attempt) => attempt.outcome === 'in_progress').length,
  }
}

function totalEarned(progress: CategoryProgress[]) {
  return roundCredit(
    progress.filter((item) => item.countsTowardTotal).reduce((sum, item) => sum + item.recognizedCredits, 0),
  )
}

function totalPending(attempts: CourseAttempt[]) {
  return roundCredit(
    attempts.filter((attempt) => attempt.outcome === 'in_progress').reduce((sum, attempt) => sum + attempt.originalCredits, 0),
  )
}

function buildReport(plan: CurriculumPlan, attempts: CourseAttempt[], mode: 'source' | 'local', recordsVersion: number, generatedAt?: string): AuditReport {
  const progress = progressFrom(plan, attempts, mode)
  const counts = courseCounts(attempts, plan.courses)
  const source = mode === 'source'
  return {
    id: source ? dataset.auditSnapshot.snapshotId : `local-${recordsVersion}`,
    planId: plan.id,
    planName: plan.name,
    planVersion: plan.version,
    recordsVersion,
    generatedAt: generatedAt ?? (source ? '2026-11-12 12:41' : ''),
    stale: false,
    ruleResults: nodeResults(plan, attempts, mode),
    summary: {
      metCount: null,
      unmetCount: null,
      pendingCount: null,
      recognizedCredits: totalEarned(progress),
      requiredCredits: plan.totalRequiredCredits,
      pendingCredits: totalPending(attempts),
      pendingRecognitionCount: dataset.candidateCourseMappings.length,
      basis: source ? 'source_snapshot' : 'local_simulation',
      basisLabel: source ? '源页面快照' : '本地试算',
      gpa: source ? dataset.sourceOverview.gpa : null,
      courseCounts: counts,
      ruleCountNote: dataset.auditSnapshot.ruleCountUnavailableReason,
    },
    risks: buildRisks(),
    categoryProgress: progress,
  }
}

export function calculateSnapshotAudit(input: {
  attempts: CourseAttempt[]
  plan: CurriculumPlan
  recordsVersion: number
  generatedAt?: string
}) {
  return buildReport(input.plan, input.attempts, 'local', input.recordsVersion, input.generatedAt)
}

function assertSeed(state: AppState) {
  const fail = (message: string) => {
    throw new Error(`虚拟数据自检失败：${message}`)
  }
  const report = state.report
  if (!report) fail('没有源页面快照')
  const summary = report!.summary
  const counts = summary.courseCounts
  if (state.student.name !== '林知远' || state.student.studentNumber !== 'DEMO-STUDENT-001') fail('学生标识不正确')
  if (state.student.major !== '计算机科学与技术' || state.student.enrollmentYear !== 2023) fail('专业或入学年份未补齐')
  if (state.plans[0]?.name !== '计算机科学与技术本科培养方案（演示）' || state.plans[0]?.version !== '2023') fail('方案名称或版本未补齐')
  if (state.plans[0]?.applicableYear !== '2023') fail('方案适用年级未补齐')
  if (state.attempts.length !== dataset.derivedSummary.nonCatalogOnlyRowCount) fail(`档案应为 ${dataset.derivedSummary.nonCatalogOnlyRowCount} 条`)
  if (state.plans[0]?.courses.length !== dataset.derivedSummary.catalogEntryCount) fail('课程目录条数不正确')
  if (summary.recognizedCredits !== dataset.derivedSummary.totalEarnedCredits) fail(`已获学分应为 ${dataset.derivedSummary.totalEarnedCredits}`)
  if (summary.requiredCredits !== dataset.derivedSummary.totalRequiredCredits) fail('要求学分不正确')
  if (!counts || counts.passed !== 55 || counts.failed !== 22 || counts.notTaken !== 31 || counts.studying !== 5) fail('课程状态计数不正确')
  if (state.attempts.some((attempt) => attempt.outcome === 'passed' && attempt.recognitionStatus !== 'unspecified')) fail('空认定状态被写成了待确认或已认定')
  const ipt = state.attempts.find((attempt) => attempt.courseCode === 'IPT00905')
  if (!ipt || ipt.outcome !== 'passed' || ipt.grade !== 0 || ipt.retakeGrade !== 91) fail('IPT00905 应按源状态记为已修，并保留 0 分与重修 91')
  const blank = state.attempts.filter((attempt) => attempt.outcome === 'in_progress' && !attempt.gradeAcademicYear)
  if (blank.length !== 3 || blank.some((attempt) => attempt.semester !== '')) fail('在修且学年空白的课程被填了学年')
  const local = calculateSnapshotAudit({ attempts: state.attempts, plan: state.plans[0]!, recordsVersion: 1, generatedAt: 'check' })
  if (local.summary.recognizedCredits !== 100) fail(`本地试算总学分应为 100，实际 ${local.summary.recognizedCredits}`)
  const localGeneral = local.categoryProgress.find((item) => item.categoryId === 'general_elective')
  if (localGeneral?.status !== 'unmet' || localGeneral.recognizedCredits < 10) fail('通识选修不能因总学分达标而判为全部满足')
  const direction = local.categoryProgress.find((item) => item.categoryId === 'direction')
  if (!direction || direction.recognizedCredits !== 8) fail('方向选修不应把两个分支相加')
  const classroom = report!.categoryProgress.find((item) => item.categoryId === 'classroom')
  if (!classroom || classroom.requiredCredits !== 147.5 || classroom.recognizedCredits !== 98) fail('课堂教学源数字被改写')
  const average = calculatePassedAverage(state.attempts)
  if (average.courseCount !== 50 || average.credits !== 98 || average.weightedTotal !== 7118 || average.average !== 72.63) {
    fail(`已通过课程均分应为 72.63（50 门、98 学分），实际 ${average.average}`)
  }
}

export function createSeedState(): AppState {
  const plan = buildPlan()
  const attempts = buildAttempts()
  const student = {
    id: dataset.studentProfile.id,
    name: dataset.studentProfile.name,
    studentNumber: dataset.studentProfile.studentNumber,
    institution: dataset.studentProfile.institution,
    major: dataset.studentProfile.major,
    enrollmentYear: dataset.studentProfile.enrollmentYear,
    selectedPlanId: dataset.studentProfile.selectedPlanId,
    gpa: dataset.sourceOverview.gpa,
  }
  const report = buildReport(plan, attempts, 'source', 1, '2026-11-12 12:41')
  const state: AppState = {
    schemaVersion: SCHEMA_VERSION,
    student,
    attempts,
    plans: [plan],
    recordsUpdatedAt: '2026-11-12 12:41',
    recordsVersion: 1,
    report,
  }
  assertSeed(state)
  return state
}

const PLACEHOLDER_VALUES = new Set(['', '未提供', '专业未提供', '入学年份未提供', '版本未提供', '{{user}}', '当前修读方案（版本未提供）'])

function isPlaceholder(value: string | null | undefined) {
  return value == null || PLACEHOLDER_VALUES.has(value)
}

/** 补齐旧演示档案里的占位身份和方案信息，并把演示学生的入学年级从 2022 更新为 2023。不改课程与成绩。 */
export function migrateDemoMetadata(state: AppState): AppState {
  if (state.student.id !== 'demo-student-001') return state
  const next = structuredClone(state)
  if (isPlaceholder(next.student.name)) next.student.name = '林知远'
  if (isPlaceholder(next.student.major)) next.student.major = '计算机科学与技术'
  if (next.student.enrollmentYear == null || next.student.enrollmentYear === 2022) next.student.enrollmentYear = 2023
  const plan = next.plans.find((item) => item.id === 'source-current-plan')
  if (plan) {
    if (plan.note.includes('本例2022级')) plan.note = plan.note.replaceAll('本例2022级', '本例2023级')
    if (isPlaceholder(plan.name)) plan.name = '计算机科学与技术本科培养方案（演示）'
    if (isPlaceholder(plan.major)) plan.major = '计算机科学与技术'
    if (isPlaceholder(plan.version)) plan.version = '2023'
    if (isPlaceholder(plan.applicableYear)) plan.applicableYear = '2023'
  }
  if (next.report?.planId === 'source-current-plan') {
    if (isPlaceholder(next.report.planName)) next.report.planName = '计算机科学与技术本科培养方案（演示）'
    if (isPlaceholder(next.report.planVersion)) next.report.planVersion = '2023'
  }
  return next
}

export function createUploadSample(base: CurriculumPlan): CurriculumPlan {
  const sample = cloneData(base)
  sample.id = ''
  sample.name = '计算机科学与技术本科培养方案（上传解析示例）'
  sample.status = 'draft'
  sample.note = '演示解析结果。内容来自内置示例，不是上传文件的真实正文。'
  sample.basedOnVersion = base.version
  return sample
}
