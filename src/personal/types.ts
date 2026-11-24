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
  categoryId: string | null
  matchedPlanCode: string | null
  assignmentSource: 'plan' | 'transcript' | 'teacher' | 'manual' | null
}

export interface PersonalProfile {
  id: string
  label: string
  plan: PersonalPlan
  records: PersonalRecord[]
  sourceGrades: string
  isDemo: boolean
}
