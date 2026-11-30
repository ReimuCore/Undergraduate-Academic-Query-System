import Ajv from 'ajv'

export function validateResult(result, schema, document) {
  const validator = new Ajv({ allErrors: true, strict: true }).compile(schema)
  const errors = []
  const warnings = []
  if (!validator(result)) {
    return {
      valid: false,
      errors: validator.errors.map((error) => error.instancePath + ' ' + error.message),
      warnings,
      plans: [],
    }
  }
  const locators = new Set(document?.blocks.map((block) => block.locator) ?? [])
  const plans = []
  for (const [index, plan] of result.plans.entries()) {
    const label = 'plans[' + index + '] ' + plan.name + ' '
    const categoryIds = new Set(plan.categories.map((row) => row.id))
    const courseIds = new Set(plan.courses.map((row) => row.id))
    const poolIds = new Set(plan.coursePools.map((row) => row.id))
    for (const key of ['categories', 'courses', 'rules', 'coursePools', 'creditTransfers']) {
      const ids = plan[key].map((row) => row.id)
      if (new Set(ids).size !== ids.length) errors.push(label + key + ' 有重复 id')
    }
    for (const category of plan.categories) {
      const seen = new Set([category.id])
      let node = category
      while (node.parentId) {
        if (seen.has(node.parentId)) { errors.push(label + '分类层级形成循环 ' + category.id); break }
        seen.add(node.parentId)
        const parent = plan.categories.find((row) => row.id === node.parentId)
        if (!parent) { errors.push(label + '分类引用不存在的 parentId ' + node.parentId); break }
        node = parent
      }
      if (category.countsTowardTotal && category.requiredCredits == null) warnings.push(label + category.name + ' 参与合计但要求学分未知')
      if (category.countsTowardTotal) {
        for (const ancestor of [...seen].slice(1)) {
          if (plan.categories.find((row) => row.id === ancestor)?.countsTowardTotal) {
            errors.push(label + '父子分类同时计入总学分 ' + category.id + ' / ' + ancestor)
          }
        }
      }
    }
    for (const course of plan.courses) {
      if (!categoryIds.has(course.categoryId)) errors.push(label + '课程引用不存在的 categoryId ' + course.id)
      if (course.credits == null || !course.code) warnings.push(label + '课程缺少代码或学分 ' + course.name)
    }
    function references(selection, where) {
      if (selection.kind === 'all') return
      for (const [key, available] of [['categoryIds', categoryIds], ['courseIds', courseIds], ['poolIds', poolIds]]) {
        for (const id of selection[key] ?? []) if (!available.has(id)) errors.push(label + where + ' 引用不存在的 ' + key + ' ' + id)
      }
      if (![...(selection.categoryIds ?? []), ...(selection.courseIds ?? []), ...(selection.poolIds ?? [])].length) {
        errors.push(label + where + ' 课程集合为空')
      }
    }
    for (const pool of plan.coursePools) references(pool, '课程池 ' + pool.id)
    for (const transfer of plan.creditTransfers) {
      if (!poolIds.has(transfer.fromPoolId) || !poolIds.has(transfer.whenPoolSelected)) errors.push(label + '抵用引用不存在的课程池 ' + transfer.id)
      if (!categoryIds.has(transfer.toCategoryId)) errors.push(label + '抵用引用不存在的类别 ' + transfer.id)
      if (transfer.fromPoolId === transfer.whenPoolSelected) errors.push(label + '跨方向抵用的来源与所选方向相同 ' + transfer.id)
    }
    let reviewNodes = 0
    function expression(node, where) {
      if (node.children) {
        if (node.op === 'CHOOSE' && (node.min > node.children.length || (node.max != null && (node.max < node.min || node.max > node.children.length)))) errors.push(label + where + ' 分支选取数量无效')
        node.children.forEach((child, index) => expression(child, where + '.children[' + index + ']'))
      }
      if (node.selector) references(node.selector, where)
      if (node.numerator) references(node.numerator, where + '.numerator')
      if (node.denominator) references(node.denominator, where + '.denominator')
      if (node.op === 'COURSE_COUNT' && node.max != null && node.max < node.min) errors.push(label + where + ' 选课门数上限小于下限')
      const ids = node.op === 'COURSE' ? [node.courseId] : [...(node.beforeCourseIds ?? []), ...(node.afterCourseIds ?? [])]
      for (const id of ids) if (!courseIds.has(id)) errors.push(label + where + ' 引用不存在的 courseId ' + id)
      if (node.op === 'REVIEW') reviewNodes++
    }
    for (const rule of plan.rules) {
      expression(rule.expression, '规则 ' + rule.id)
    }
    if (reviewNodes) warnings.push(label + reviewNodes + ' 个规则节点需要核对，不能视为已可自动审核')
    for (const row of [...plan.categories, ...plan.courses, ...plan.rules, ...plan.issues, ...plan.coursePools, ...plan.creditTransfers]) {
      for (const id of row.sourceIds) if (document && !locators.has(id)) errors.push(label + '引用不存在的原文位置 ' + id)
    }
    const counted = plan.categories.filter((row) => row.countsTowardTotal)
    const total = counted.reduce((sum, row) => sum + (row.requiredCredits ?? 0), 0)
    if (plan.totalRequiredCredits != null && Math.abs(total - plan.totalRequiredCredits) > 0.01) {
      warnings.push(label + '计入分类之和 ' + total + ' 与毕业总学分 ' + plan.totalRequiredCredits + ' 不一致，需要对照原文')
    }
    plans.push({
      name: plan.name, trainingType: plan.trainingType, totalRequiredCredits: plan.totalRequiredCredits,
      categories: plan.categories.length, courses: plan.courses.length, rules: plan.rules.length, issues: plan.issues.length,
      coursePools: plan.coursePools.length, creditTransfers: plan.creditTransfers.length, reviewNodes,
    })
  }
  if (!document) warnings.push('未提供提取原文，原文位置的存在性尚未校验。')
  warnings.push('字段、引用及证据校验通过后，仍需对照原文核查漏课和规则含义。')
  return { valid: errors.length === 0, errors, warnings, plans }
}
