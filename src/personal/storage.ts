import { createSeedState } from '@/mocks/demoData'
import type { PersonalProfile, PersonalRecord } from './types'

const KEY = 'uaqs.personal.profiles.v1'
const SELECTED = 'uaqs.personal.selected.v1'

function demoProfiles(): PersonalProfile[] {
  const seed = createSeedState()
  const plan = seed.plans[0]!
  const byCode = new Map(plan.courses.map((course) => [course.code, course]))
  const base: PersonalProfile = {
    id: 'demo-a',
    label: '演示学生甲',
    isDemo: true,
    sourceGrades: '内置演示数据',
    plan: {
      name: plan.name,
      version: plan.version,
      totalRequiredCredits: plan.totalRequiredCredits,
      categories: plan.categories.filter((category) => ['classroom', 'practical'].includes(category.id) && category.requiredCredits != null)
        .map((category) => ({ id: category.id, name: category.name, requiredCredits: category.requiredCredits! })),
      courses: plan.courses.map((course) => ({
        code: course.code,
        name: course.name,
        credits: course.credits,
        suggestedTerm: course.suggestedSemester,
        categoryId: course.categoryId === 'practical' ? 'practical' : 'classroom',
        required: course.courseType === 'required',
      })),
      sourceFile: '内置演示方案',
    },
    records: seed.attempts.map((attempt, index): PersonalRecord => {
      const course = byCode.get(attempt.courseCode)
      return {
        id: `demo-${index}`,
        code: attempt.courseCode,
        name: attempt.courseName,
        credits: attempt.originalCredits,
        academicYear: attempt.semester,
        term: '',
        grade: attempt.outcome === 'passed' ? '合格' : attempt.outcome === 'failed' ? '不及格' : '缓考',
        examType: '演示记录',
        sourceCategory: course?.categoryId ?? '',
        invalid: false,
        categoryId: course ? (course.categoryId === 'practical' ? 'practical' : 'classroom') : null,
        matchedPlanCode: course?.code ?? null,
        assignmentSource: course ? 'plan' : null,
      }
    }),
  }
  const second: PersonalProfile = {
    ...base,
    id: 'demo-b',
    label: '演示学生乙',
    records: base.records.map((record, index) => index % 11 === 0 ? { ...record, grade: '不及格' } : { ...record }),
  }
  return [base, second]
}

export function loadProfiles(): PersonalProfile[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    return [...demoProfiles(), ...(Array.isArray(saved) ? saved as PersonalProfile[] : [])]
  } catch {
    return demoProfiles()
  }
}

export function selectedProfileId() {
  try { return localStorage.getItem(SELECTED) || 'demo-a' } catch { return 'demo-a' }
}

export function selectProfile(id: string) {
  localStorage.setItem(SELECTED, id)
}

export function saveProfile(profile: PersonalProfile) {
  const imported = loadProfiles().filter((item) => !item.isDemo && item.id !== profile.id)
  localStorage.setItem(KEY, JSON.stringify([...imported, profile]))
  selectProfile(profile.id)
}

export function removeProfile(id: string) {
  const imported = loadProfiles().filter((item) => !item.isDemo && item.id !== id)
  localStorage.setItem(KEY, JSON.stringify(imported))
  selectProfile('demo-a')
}
