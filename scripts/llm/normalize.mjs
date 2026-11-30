// “选用一个满足要求的分支”与 OR 等价。此处只统一表示，不推断原文含义。
export function normalizeRules(input) {
  const result = structuredClone(input)
  const changes = []
  function visit(node, path) {
    if (!node || typeof node !== 'object') return node
    if (Array.isArray(node.children)) node.children = node.children.map((child, index) => visit(child, path + '.children[' + index + ']'))
    if (node.op === 'CHOOSE' && node.min === 1 && node.max === 1 && node.children?.length >= 2) {
      changes.push({ path, from: 'CHOOSE(1,1)', to: 'OR', reason: '选用一个满足要求的分支，统一为 OR；允许学生多修。' })
      return { op: 'OR', label: node.label, children: node.children }
    }
    return node
  }
  if (Array.isArray(result?.plans)) result.plans.forEach((plan, index) => Array.isArray(plan?.rules) && plan.rules.forEach((rule, ruleIndex) => {
    if (!rule || typeof rule !== 'object') return
    rule.expression = visit(rule.expression, 'plans[' + index + '].rules[' + ruleIndex + '].expression')
  }))
  return { result, changes }
}
