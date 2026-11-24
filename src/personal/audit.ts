import type { PersonalProfile, PersonalRecord } from './types'

export function recordStatus(record: PersonalRecord): 'passed' | 'failed' | 'pending' {
  if (record.invalid) return 'pending'
  const grade = record.grade.trim()
  if (/^\d+(\.\d+)?$/.test(grade)) return Number(grade) >= 60 ? 'passed' : 'failed'
  if (['优秀', '良好', '中等', '及格', '合格', '通过'].includes(grade)) return 'passed'
  if (['不及格', '不合格', '未通过'].includes(grade)) return 'failed'
  return 'pending'
}

export function auditProfile(profile: PersonalProfile) {
  const passed = new Map<string, PersonalRecord>()
  for (const record of profile.records) {
    if (!record.categoryId || recordStatus(record) !== 'passed') continue
    passed.set(record.matchedPlanCode || record.code, record)
  }
  const counted = [...passed.values()]
  const earnedCredits = counted.reduce((sum, record) => sum + record.credits, 0)
  const categories = profile.plan.categories.map((category) => {
    const earned = counted.filter((record) => record.categoryId === category.id)
      .reduce((sum, record) => sum + record.credits, 0)
    return { ...category, earnedCredits: earned, missingCredits: Math.max(0, category.requiredCredits - earned) }
  })
  const missingRequired = profile.plan.courses.filter((course) => course.required && !passed.has(course.code))
  const pendingMapping = profile.records.filter((record) => !record.categoryId && !record.invalid)
  const pendingGrade = profile.records.filter((record) => recordStatus(record) === 'pending' && !record.invalid)
  return {
    earnedCredits,
    requiredCredits: profile.plan.totalRequiredCredits,
    missingCredits: Math.max(0, profile.plan.totalRequiredCredits - earnedCredits),
    categories,
    missingRequired,
    pendingMapping,
    pendingGrade,
    countedCourseCount: counted.length,
  }
}
