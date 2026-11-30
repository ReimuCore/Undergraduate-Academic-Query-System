/** 本地档案的结构版本。不兼容时回到未导入状态。 */
export const SCHEMA_VERSION = 3

export const STORAGE_KEY = 'uaqs.academic.v3'

/** 修读结果。与认定状态、审核规则状态相互独立。 */
export type AttemptOutcome = 'passed' | 'failed' | 'in_progress' | 'pending_grade'

/** 认定状态。unspecified 表示该字段没有提供。 */
export type RecognitionStatus = 'recognized' | 'pending' | 'excluded' | 'unspecified'

export type ScoreValue = number | string | null

export type AuditBasis = 'source_snapshot' | 'local_simulation'

export type RuleStatus = 'met' | 'unmet' | 'pending'

export type PlanStatus = 'draft' | 'confirmed'

/** unsupported 保持待确认，不视为满足。 */
export type RuleType = 'credits' | 'required_courses' | 'min_courses' | 'unsupported' | 'expression'

export type MeasureUnit = 'credit' | 'course' | 'percent' | 'none'

export type CourseKind = 'required' | 'elective'

export interface StudentProfile {
  id: string
  name: string
  studentNumber: string
  institution: string
  major: string | null
  enrollmentYear: number | null
  selectedPlanId: string
  gpa: number | null
}

export interface CourseAttempt {
  /** 修读记录 id，同一门课可以有多条，不能拿课程代码代替。 */
  id: string
  courseCode: string
  courseName: string
  originalCredits: number
  semester: string
  gradeDisplay: string
  outcome: AttemptOutcome
  recognitionStatus: RecognitionStatus
  /** 对应的方案课程；excluded 记录可保留关联，但不计学分。 */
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
  /** 教务原始记录标识；同一课程的多次考试各自保留。 */
  sourceRecordId?: string
  transcriptMatch?: 'matched' | 'name_match' | 'physical_education' | 'component' | 'category' | 'open_elective' | 'outside_plan' | 'review' | 'manual'
  /** 仅计算时生成，不写入原始成绩。 */
  derivedFromCourseIds?: string[]
  codeMismatchPending?: boolean
  nameMismatchPending?: boolean
  transcriptNotes?: string[]
  transcriptFields?: Record<string, string>
  sourceCourseGroup?: string | null
  examType?: string | null
  weightedGradePoint?: number | null
  gradeNote?: string | null
  teachingClass?: string | null
  candidateCourseIds?: string[]
  classificationReview?: string | null
}

export interface SourceReference {
  id: string
  fileName: string
  location: string
  excerpt: string
  isDemo: boolean
}

export interface CourseCategory {
  completionCourseId?: string
  academicRole?: 'classroom' | 'practical' | 'professional_elective' | 'general_elective' | 'personalized'
  id: string
  name: string
  parentId: string | null
  requiredCredits: number | null
  /** 为 false 的类别不加入毕业要求总学分，避免把父子节点重复累计。 */
  countsTowardTotal: boolean
  description: string
  sourceEarnedCredits?: number | null
  sourceMissingCredits?: number | null
  sourceCourseCount?: number | null
  sourcePassedCourseCount?: number | null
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
  completionParentId?: string
  completionChildIds?: string[]
  recordKind?: 'catalog_only' | 'course_summary'
  requirementGroupPath?: string[]
  transcriptSummary?: {
    recordCount: number; bestAttemptId: string | null; maximumGrade: ScoreValue; makeupGrade: ScoreValue; retakeGrade: ScoreValue
    gradePoint: number | null; gradeAcademicYear: string | null; gradeSemester: number | null
  }
  creditsKnown?: boolean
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
  /** 成绩单上的课程按类别计入，没有对应的方案课程。 */
  importedExtra?: boolean
}

export interface GraduationRule {
  completionCourseId?: string
  expression?: import('./structured').RuleExpression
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
  structured?: import('./structured').StructuredPlan
  rootCategoryId?: string
  totalCreditsKnown?: boolean
  ruleSelections?: Record<string, number>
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
  evaluation?: import('./structured').RuleEvaluation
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
  courseCounts?: CourseStatusCounts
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
  importRevision?: number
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
  sourceRecordId?: string
  transcriptMatch?: CourseAttempt['transcriptMatch']
  codeMismatchPending?: boolean
  nameMismatchPending?: boolean
  transcriptNotes?: string[]
  transcriptFields?: Record<string, string>
  sourceCourseGroup?: string | null
  examType?: string | null
  weightedGradePoint?: number | null
  gradeNote?: string | null
  teachingClass?: string | null
  candidateCourseIds?: string[]
  classificationReview?: string | null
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
