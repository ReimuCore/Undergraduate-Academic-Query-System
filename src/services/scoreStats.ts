import type { CourseAttempt } from '@/types'

export interface PassedAverage {
  /** 没有符合口径的记录时为 null，不显示成 0 分。 */
  average: number | null
  courseCount: number
  credits: number
  weightedTotal: number
}

function isCountedGrade(value: CourseAttempt['maximumGrade']): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 60
}

/**
 * 已通过课程均分（试算）。
 * 只纳入已修、学分大于 0、最大成绩为数字且不低于 60 的记录。
 * 每个课程代码只计一次最大成绩，不把正考、补考、重修再加一遍。
 */
export function calculatePassedAverage(attempts: CourseAttempt[]): PassedAverage {
  const chosen = new Map<string, CourseAttempt>()
  for (const attempt of attempts) {
    if (attempt.outcome !== 'passed' || !(attempt.originalCredits > 0) || !isCountedGrade(attempt.maximumGrade)) continue
    const current = chosen.get(attempt.courseCode)
    if (!current || attempt.maximumGrade > (current.maximumGrade as number)) chosen.set(attempt.courseCode, attempt)
  }
  const rows = [...chosen.values()]
  const credits = rows.reduce((sum, attempt) => sum + attempt.originalCredits, 0)
  const weightedTotal = rows.reduce((sum, attempt) => sum + (attempt.maximumGrade as number) * attempt.originalCredits, 0)
  if (credits <= 0) return { average: null, courseCount: 0, credits: 0, weightedTotal: 0 }
  return {
    average: Math.round((weightedTotal / credits) * 100) / 100,
    courseCount: rows.length,
    credits: Math.round(credits * 10) / 10,
    weightedTotal: Math.round(weightedTotal * 100) / 100,
  }
}
