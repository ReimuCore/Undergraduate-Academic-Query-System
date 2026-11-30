export type CourseSelector = { kind: 'all' } | { kind: 'set'; categoryIds: string[]; courseIds: string[]; poolIds: string[] }
export type RuleExpression =
  | { op: 'AND'; label: string; children: RuleExpression[] }
  | { op: 'OR'; label: string; children: RuleExpression[] }
  | { op: 'CHOOSE'; label: string; min: number; max: number | null; children: RuleExpression[] }
  | { op: 'CREDITS'; label: string; min: number; selector: CourseSelector }
  | { op: 'COURSE_COUNT'; label: string; min: number; max: number | null; selector: CourseSelector }
  | { op: 'COURSE'; label: string; courseId: string }
  | { op: 'RATIO'; label: string; minPercent: number; numerator: CourseSelector; denominator: CourseSelector }
  | { op: 'PREREQUISITE'; label: string; beforeCourseIds: string[]; afterCourseIds: string[] }
  | { op: 'REVIEW'; label: string; reason: string }
export interface StructuredRule {
  id: string; name: string; scope: 'major' | 'minor' | 'second_major' | 'program_design' | 'unknown'
  modality: 'required' | 'recommended'; expression: RuleExpression; condition: string; sourceIds: string[]
}
export interface StructuredPlan {
  name: string; major: string; majorCode: string | null; version: string | null; applicableYear: string | null
  trainingType: string; degree: string | null; durationYears: number | null; totalRequiredCredits: number | null
  categories: Array<{ id: string; name: string; parentId: string | null; requiredCredits: number | null; countsTowardTotal: boolean; description: string; sourceIds: string[] }>
  courses: Array<{ id: string; code: string | null; name: string; credits: number | null; courseType: 'required' | 'elective' | 'unknown'; categoryId: string; suggestedSemester: string | null; hours: { total: number | null; theory: number | null; experiment: number | null; practice: number | null; labor: number | null }; minor: boolean | null; secondMajor: boolean | null; notes: string; sourceIds: string[] }>
  rules: StructuredRule[]
  coursePools: Array<{ id: string; name: string; categoryIds: string[]; courseIds: string[]; sourceIds: string[] }>
  creditTransfers: Array<{ id: string; fromPoolId: string; toCategoryId: string; whenPoolSelected: string; counting: 'once'; sourceIds: string[] }>
  issues: Array<{ field: string; message: string; sourceIds: string[] }>
}
export interface ImportResponse {
  importId: string; filename: string; result: { schemaVersion: 3; plans: StructuredPlan[] }
  validation: { valid: boolean; errors: string[]; warnings: string[] }; warnings: string[]
}
export interface RuleEvaluation {
  op: RuleExpression['op']; label: string; status: 'met' | 'unmet' | 'pending'
  actual: number | null; required: number | null; unit: 'credit' | 'course' | 'percent' | 'none'
  explanation: string; children: RuleEvaluation[]; courseIds: string[]
}
