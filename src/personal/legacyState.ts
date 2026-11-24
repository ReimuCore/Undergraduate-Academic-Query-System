import { calculateAudit } from '@/services/auditCalculator'
import type { AppState, CourseAttempt, CurriculumPlan } from '@/types'
import { recordStatus } from './audit'
import type { PersonalProfile } from './types'

export function legacyState(profile: PersonalProfile): AppState {
  const planId = `personal-${profile.id}`
  const hasClassroom = profile.plan.categories.some((item) => item.id === 'classroom')
  const categories: CurriculumPlan['categories'] = [
    ...hasClassroom ? [] : [{ id: 'classroom', name: '课堂教学', parentId: null, requiredCredits: profile.plan.totalRequiredCredits - (profile.plan.categories.find((item) => item.id === 'practical')?.requiredCredits ?? 0), countsTowardTotal: false, description: '分类汇总', showCreditValues: true }],
    ...profile.plan.categories.map((item) => ({ id: item.id, name: item.name, parentId: hasClassroom || item.id === 'practical' ? null : 'classroom', requiredCredits: item.requiredCredits, countsTowardTotal: true, description: '从导入的培养方案读取', showCreditValues: true })),
  ]
  const courses: CurriculumPlan['courses'] = profile.plan.courses.map((item) => ({
    id: item.code, code: item.code, name: item.name, credits: item.credits,
    suggestedSemester: item.suggestedTerm, courseType: item.required ? 'required' : 'elective',
    categoryId: item.categoryId, groupId: null,
  }))
  const known = new Set(courses.map((item) => item.id))
  for (const record of profile.records) {
    const id = record.matchedPlanCode || record.code
    if (!record.categoryId || known.has(id)) continue
    courses.push({ id, code: record.code, name: record.name, credits: record.credits, suggestedSemester: '', courseType: 'elective', categoryId: record.categoryId, groupId: null })
    known.add(id)
  }
  const rules: CurriculumPlan['rules'] = profile.plan.categories.map((item) => ({
    id: `credits-${item.id}`, categoryId: item.id, name: `${item.name}学分`, type: 'credits',
    requiredValue: item.requiredCredits, unit: 'credit', description: '导入方案的最低学分',
    courseIds: [], groupId: null, sourceId: 'imported', unsupportedReason: '',
  }))
  for (const item of profile.plan.courses.filter((course) => course.required)) {
    rules.push({ id: `required-${item.code}`, categoryId: item.categoryId, name: `${item.name}必修`, type: 'required_courses', requiredValue: 1, unit: 'course', description: '导入方案的必修课程', courseIds: [item.code], groupId: null, sourceId: 'imported', unsupportedReason: '' })
  }
  const plan: CurriculumPlan = {
    id: planId, name: profile.plan.name, major: profile.plan.name.replace(/(?:专业|本科)培养方案.*/, ''),
    applicableYear: profile.plan.version, version: profile.plan.version, status: 'confirmed',
    totalRequiredCredits: profile.plan.totalRequiredCredits, categories, groups: [], courses, rules,
    sources: [], updatedAt: '本机导入', note: `由 ${profile.plan.sourceFile} 导入；未提供的细则仍需人工确认`, basedOnVersion: null,
  }
  const attempts: CourseAttempt[] = profile.records.map((record) => {
    const status = recordStatus(record)
    return {
      id: record.id, courseCode: record.code, courseName: record.name, originalCredits: record.credits,
      semester: `${record.academicYear} ${record.term}`, gradeDisplay: record.grade,
      outcome: status === 'passed' ? 'passed' : status === 'failed' ? 'failed' : 'pending_grade',
      recognitionStatus: record.categoryId && !record.invalid ? 'recognized' : 'pending',
      recognizedCourseId: record.categoryId ? record.matchedPlanCode || record.code : null,
      recognizedCredits: record.categoryId && status === 'passed' && !record.invalid ? record.credits : 0,
      reason: record.assignmentSource === 'teacher' ? '按提供的教师认定口径归入个性化课程，仍需学校确认' : record.categoryId ? '' : '课程对应待核实',
      source: profile.sourceGrades, categoryId: record.categoryId ?? '', maximumGrade: /^\d+(\.\d+)?$/.test(record.grade) ? Number(record.grade) : record.grade,
      grade: /^\d+(\.\d+)?$/.test(record.grade) ? Number(record.grade) : record.grade,
      makeupGrade: null, retakeGrade: null, gradePoint: null, gradeAcademicYear: record.academicYear,
      gradeSemester: Number(record.term) || null, suggestedAcademicYear: null, suggestedSemester: null,
      sourceCourseCategory: record.sourceCategory, courseNature: null, studyStatusSource: null, requirementGroupPath: [],
    }
  })
  const student = { id: profile.id, name: profile.label, studentNumber: '本机档案', institution: '未提供', major: plan.major, enrollmentYear: null, selectedPlanId: planId, gpa: null }
  const report = calculateAudit({ student, attempts, plan, recordsVersion: 1 })
  const classroom = report.categoryProgress.find((item) => item.categoryId === 'classroom')
  if (classroom && !hasClassroom) {
    classroom.recognizedCredits = report.categoryProgress.filter((item) => item.categoryId !== 'classroom' && item.categoryId !== 'practical').reduce((sum, item) => sum + item.recognizedCredits, 0)
    classroom.status = classroom.recognizedCredits >= (classroom.requiredCredits ?? 0) ? 'met' : 'unmet'
  }
  report.summary.basis = 'local_simulation'
  report.summary.basisLabel = '个人文件试算'
  report.summary.pendingRecognitionCount = new Set(attempts.filter((item) => item.recognitionStatus === 'pending').map((item) => item.courseCode)).size
  for (const category of plan.categories) {
    const progress = report.categoryProgress.find((item) => item.categoryId === category.id)
    category.sourceEarnedCredits = progress?.recognizedCredits ?? 0
    category.sourceMissingCredits = Math.max(0, (category.requiredCredits ?? 0) - (progress?.recognizedCredits ?? 0))
  }
  return { schemaVersion: 3, student, attempts, plans: [plan], recordsUpdatedAt: '', recordsVersion: 1, report }
}
