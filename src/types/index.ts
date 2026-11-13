/** 本地演示数据的结构版本。不兼容时丢弃缓存并恢复示例档案。 */
export const SCHEMA_VERSION = 3

export const STORAGE_KEY = 'uaqs.academic.v3'

/** 修读结果。与认定状态、审核规则状态相互独立。 */
export type AttemptOutcome = 'passed' | 'failed' | 'in_progress' | 'pending_grade'

/** 认定状态。unspecified 表示该字段没有提供。 */
export type RecognitionStatus = 'recognized' | 'pending' | 'excluded' | 'unspecified'

/** 数字、文字或空值。 */
export type ScoreValue = number | string | null

export type AuditBasis = 'source_snapshot' | 'local_simulation'

/** 单条毕业规则的审核结论。 */
export type RuleStatus = 'met' | 'unmet' | 'pending'

export type PlanStatus = 'draft' | 'confirmed'

/**
 * credits：类别最低学分
 * required_courses：指定必修课
 * min_courses：最低门数
 * unsupported：演示计算器未实现，审核时保持待确认
 */
export type RuleType = 'credits' | 'required_courses' | 'min_courses' | 'unsupported'

export type MeasureUnit = 'credit' | 'course' | 'none'

export type CourseKind = 'required' | 'elective'

export interface StudentProfile {
  id: string
  name: string
  studentNumber: string
  institution: string
  major: string | null
  enrollmentYear: number | null
  selectedPlanId: string
  /** 没有绩点时为 null。 */
  gpa: number | null
}

export interface CourseAttempt {
  /** 修读记录 id，同一门课可以有多条，不能拿课程代码代替。 */
  id: string
  courseCode: string
  courseName: string
  originalCredits: number
  semester: string
  /** 数字或“优秀”“合格”等文字。 */
  gradeDisplay: string
  outcome: AttemptOutcome
  recognitionStatus: RecognitionStatus
  /**
   * 认定到的方案课程 id。
   * 已认定时必须由用户显式选择；不按课程名称自动匹配。
   * 不计入的记录也可以保存对应课程，仅用于追溯，不计学分。
   */
  recognizedCourseId: string | null
  recognizedCredits: number
  reason: string
  source: string
  /** 筛选和待确认记录归类用。已认定学分以方案课程所属类别为准。 */
  categoryId: string
  maximumGrade: ScoreValue
  grade: ScoreValue
  makeupGrade: ScoreValue
  retakeGrade: ScoreValue
  gradePoint: number | null
  gradeAcademicYear: string | null
  gradeSemester: number | null
  suggestedAcademicYear: string | null
  suggestedSemester: number | null
  sourceCourseCategory: string | null
  courseNature: string | null
  studyStatusSource: string | null
  requirementGroupPath: string[]
}

export interface SourceReference {
  id: string
  fileName: string
  location: string
  excerpt: string
  /** 始终为示例摘录，不表示学校正式文件。 */
  isDemo: true
}

export interface CourseCategory {
  id: string
  name: string
  parentId: string | null
  requiredCredits: number | null
  /** 为 false 的类别不加入毕业要求总学分，避免把父子节点重复累计。 */
  countsTowardTotal: boolean
  description: string
  sourceEarnedCredits?: number | null
  sourceMissingCredits?: number | null
  childOperator?: 'AND' | 'OR' | null
  sourceIndicator?: string | null
  showCreditValues?: boolean
}

export interface CourseGroup {
  id: string
  categoryId: string
  name: string
  description: string
}

export interface PlanCourse {
  id: string
  code: string
  name: string
  credits: number
  suggestedSemester: string
  courseType: CourseKind
  categoryId: string
  groupId: string | null
  sourceCourseCategory?: string | null
  studyStatus?: string | null
  courseNatureLabel?: string | null
}

export interface GraduationRule {
  id: string
  categoryId: string
  name: string
  type: RuleType
  requiredValue: number
  unit: MeasureUnit
  description: string
  courseIds: string[]
  groupId: string | null
  sourceId: string
  unsupportedReason: string
}

export interface CurriculumPlan {
  id: string
  name: string
  major: string
  applicableYear: string
  version: string
  status: PlanStatus
  totalRequiredCredits: number
  categories: CourseCategory[]
  groups: CourseGroup[]
  courses: PlanCourse[]
  rules: GraduationRule[]
  sources: SourceReference[]
  updatedAt: string
  note: string
  basedOnVersion: string | null
}

export interface CourseCheckItem {
  courseId: string
  code: string
  name: string
  credits: number
  state: 'completed' | 'missing' | 'pending'
  detail: string
}

export interface RelatedAttemptInfo {
  attemptId: string
  courseCode: string
  courseName: string
  semester: string
  gradeDisplay: string
  outcome: AttemptOutcome
  recognitionStatus: RecognitionStatus
  countedCredits: number
  reason: string
}

export interface AuditRuleResult {
  ruleId: string
  categoryId: string
  categoryName: string
  name: string
  ruleType: RuleType
  status: RuleStatus
  requiredValue: number
  actualValue: number
  gapValue: number
  unit: MeasureUnit
  explanation: string
  relatedAttempts: RelatedAttemptInfo[]
  courseChecks: CourseCheckItem[]
  sourceId: string
}

export interface CategoryProgress {
  categoryId: string
  name: string
  requiredCredits: number | null
  recognizedCredits: number
  pendingCredits: number
  countsTowardTotal: boolean
  status: RuleStatus
  statusReason: string
  depth?: number
  childOperator?: 'AND' | 'OR' | null
  showCreditValues?: boolean
}

export type RiskAction =
  | { type: 'record'; courseCode: string }
  | { type: 'rule'; ruleId: string; categoryId: string }

export interface AuditRisk {
  id: string
  title: string
  reason: string
  relatedLabel: string
  suggestion: string
  action: RiskAction
  priority: number
  status: RuleStatus
}

export interface CourseStatusCounts {
  catalog: number
  passed: number
  failed: number
  notTaken: number
  studying: number
}

export interface AuditSummary {
  /** 没有规则条数时为 null。 */
  metCount: number | null
  unmetCount: number | null
  pendingCount: number | null
  /** 这里是已获学分，不是课程替代认定证明。 */
  recognizedCredits: number
  requiredCredits: number
  /** 在修学分，不计入已获学分。 */
  pendingCredits: number
  pendingRecognitionCount: number
  basis?: AuditBasis
  basisLabel?: string
  gpa?: number | null
  courseCounts?: CourseStatusCounts
  ruleCountNote?: string
}

export interface AuditReport {
  id: string
  planId: string
  planName: string
  planVersion: string
  recordsVersion: number
  generatedAt: string
  /** 成绩或方案变化后置为 true。旧数字保留，但不能当作最新结论。 */
  stale: boolean
  ruleResults: AuditRuleResult[]
  summary: AuditSummary
  risks: AuditRisk[]
  categoryProgress: CategoryProgress[]
}

export interface AppState {
  schemaVersion: number
  student: StudentProfile
  attempts: CourseAttempt[]
  plans: CurriculumPlan[]
  recordsUpdatedAt: string
  recordsVersion: number
  report: AuditReport | null
}

export interface AttemptInput {
  courseCode: string
  courseName: string
  originalCredits: number
  semester: string
  gradeDisplay: string
  outcome: AttemptOutcome
  recognitionStatus: RecognitionStatus
  recognizedCourseId: string | null
  recognizedCredits: number
  reason: string
  source: string
  categoryId: string
  maximumGrade?: ScoreValue
  grade?: ScoreValue
  makeupGrade?: ScoreValue
  retakeGrade?: ScoreValue
  gradePoint?: number | null
  gradeAcademicYear?: string | null
  gradeSemester?: number | null
  suggestedAcademicYear?: string | null
  suggestedSemester?: number | null
  sourceCourseCategory?: string | null
  courseNature?: string | null
  studyStatusSource?: string | null
  requirementGroupPath?: string[]
}
