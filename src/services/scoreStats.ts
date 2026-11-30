import type { CourseAttempt, CurriculumPlan } from '@/types'
import { summarizeTranscript } from './transcript'

export interface PassedAverage {
  /** 没有符合口径的记录时为 null，不显示成 0 分。 */
  average: number | null
  courseCount: number
  credits: number
  weightedTotal: number
}

export function calculatePassedAverage(attempts: CourseAttempt[], plan?: CurriculumPlan): PassedAverage {
  const summary = summarizeTranscript(attempts, plan)
  return {
    average: summary.passedAverage, courseCount: summary.passedAverageCount,
    credits: summary.passedAverageCredits, weightedTotal: summary.passedAverageTotal,
  }
}
