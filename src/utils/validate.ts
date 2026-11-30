import type { AttemptInput, CurriculumPlan, PlanCourse } from '@/types'

const OUTCOMES = ['passed', 'failed', 'in_progress', 'pending_grade'] as const
const RECOGNITIONS = ['recognized', 'pending', 'excluded', 'unspecified'] as const

export function validateAttempt(input: AttemptInput, plan: CurriculumPlan | null) {
  const errors: string[] = []
  if (!input.courseCode.trim()) errors.push('请填写课程代码')
  if (!input.courseName.trim()) errors.push('请填写课程名称')
  if (!Number.isFinite(input.originalCredits) || input.originalCredits < 0 || input.originalCredits > 30) {
    errors.push('原始学分须为 0 到 30 之间的数字')
  }
  const gradeRequired = input.outcome === 'passed' || input.outcome === 'failed'
  if (gradeRequired && !input.gradeDisplay.trim()) {
    errors.push('请填写成绩，可以是数字或“优秀”“合格”等文字；0 分请保留为 0')
  } else if (input.gradeDisplay.trim() && /^\d+(\.\d+)?$/.test(input.gradeDisplay.trim())) {
    const score = Number(input.gradeDisplay)
    if (score < 0 || score > 100) errors.push('数字成绩须在 0 到 100 之间')
  }
  if (!OUTCOMES.includes(input.outcome)) errors.push('请选择修读结果')
  if (!RECOGNITIONS.includes(input.recognitionStatus)) errors.push('请选择认定状态')
  if (!input.categoryId && input.recognitionStatus !== 'pending' && input.recognitionStatus !== 'excluded') errors.push('请选择课程类别')
  if (input.recognitionStatus === 'recognized') {
    if (input.outcome !== 'passed') errors.push('只有修读结果为已修的记录才能标为已认定')
    if (!input.recognizedCourseId) errors.push('已认定时必须显式选择方案中的目标课程')
    else if (plan && !plan.courses.some((course) => course.id === input.recognizedCourseId)) {
      errors.push('所选认定课程不在当前审核方案中')
    }
    if (!Number.isFinite(input.recognizedCredits) || input.recognizedCredits < 0) {
      errors.push('认定学分须不小于 0')
    }
  }
  if (input.recognitionStatus === 'excluded' && !input.reason.trim()) {
    errors.push('不计入时需要填写原因')
  }
  if (input.recognitionStatus === 'pending' && !input.reason.trim()) {
    errors.push('待确认时需要填写原因')
  }
  return errors
}

export function syncPlanTotals(plan: CurriculumPlan) {
  const sum = plan.categories
    .filter((category) => category.countsTowardTotal)
    .reduce((total, category) => total + (category.requiredCredits ?? 0), 0)
  plan.totalRequiredCredits = sum
  for (const rule of plan.rules) {
    if (rule.type !== 'credits') continue
    const category = plan.categories.find((item) => item.id === rule.categoryId)
    if (category?.requiredCredits != null) rule.requiredValue = category.requiredCredits
  }
}

export function validatePlan(plan: CurriculumPlan) {
  const errors: string[] = []
  if (!plan.name.trim()) errors.push('请填写方案名称')
  if (!plan.major.trim()) errors.push('请填写专业')
  if (!plan.applicableYear.trim()) errors.push('请填写适用年级')
  if (!plan.version.trim()) errors.push('请填写版本号')
  for (const category of plan.categories) {
    if (!category.name.trim()) errors.push('课程类别名称不能为空')
    if (category.requiredCredits != null && (!Number.isFinite(category.requiredCredits) || category.requiredCredits < 0)) {
      errors.push(`${category.name || '未命名类别'}的要求学分须为不小于 0 的数字`)
    }
  }
  const courseIds = new Set<string>()
  for (const course of plan.courses) {
    if (courseIds.has(course.id)) errors.push('存在重复的课程编号')
    courseIds.add(course.id)
    if (!course.id.trim()) errors.push('存在缺少内部编号的课程')
    if (!course.name.trim()) errors.push(`${course.code || '未命名课程'}缺少名称`)
    if (!Number.isFinite(course.credits) || course.credits < 0 || course.credits > 30) {
      errors.push(`${course.name || course.code || '课程'}的学分须为 0 到 30 之间的数字`)
    }
    if (!plan.categories.some((category) => category.id === course.categoryId)) {
      errors.push(`${course.name || course.code}的所属类别不存在`)
    }
  }
  for (const rule of plan.rules) {
    if (!rule.name.trim()) errors.push('规则名称不能为空')
    if (rule.type === 'min_courses' && rule.requiredValue < 1) {
      errors.push(`${rule.name}的最低门数至少为 1`)
    }
    if (rule.type === 'required_courses') {
      const missing = rule.courseIds.filter((id) => !courseIds.has(id))
      if (missing.length > 0) errors.push(`${rule.name}引用了已删除的课程`)
    }
    if (rule.completionCourseId && !courseIds.has(rule.completionCourseId)) errors.push(`${rule.name}引用的总课程不存在`)
  }
  if (!Number.isFinite(plan.totalRequiredCredits) || plan.totalRequiredCredits < 0) errors.push('毕业总学分须为不小于 0 的数字')
  // 类别额度可能嵌套、重叠或任选，总学分不能强制等于所有类别额度的简单相加。
  for (const course of plan.courses) {
    if (course.completionChildIds?.some(id => id === course.id || !courseIds.has(id))) errors.push(`${course.name}的必修分项引用无效`)
    if (course.completionParentId && !courseIds.has(course.completionParentId)) errors.push(`${course.name}的总课程不存在`)
  }
  return errors
}

export function findPlanCourse(plan: CurriculumPlan | null, courseId: string | null): PlanCourse | null {
  if (!plan || !courseId) return null
  return plan.courses.find((course) => course.id === courseId) ?? null
}
