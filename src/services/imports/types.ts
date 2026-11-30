export interface PersonalCategory {
  id: string
  name: string
  requiredCredits: number
}

export interface PersonalCourse {
  code: string
  name: string
  credits: number
  suggestedTerm: string
  categoryId: string
  required: boolean
}

export interface PersonalPlan {
  name: string
  version: string
  applicableYear: string
  totalRequiredCredits: number
  categories: PersonalCategory[]
  courses: PersonalCourse[]
  sourceFile: string
}

export interface PersonalRecord {
  id: string
  code: string
  name: string
  credits: number
  academicYear: string
  term: string
  grade: string
  examType: string
  sourceCategory: string
  invalid: boolean
  gradePoint?: number | null
  weightedGradePoint?: number | null
  courseNature?: string
  courseGroup?: string
  gradeNote?: string
  teachingClass?: string
  rawFields?: Record<string, string>
}
