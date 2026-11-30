import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateResult } from './validate.mjs'
import { normalizeRules } from './normalize.mjs'

const schema = JSON.parse(await readFile(new URL('./schema.json', import.meta.url), 'utf8'))
const evidence = { sourceIds: ['word:p1'] }
const select = (poolIds) => ({ kind: 'set', categoryIds: [], courseIds: [], poolIds })
const course = (id) => ({
  id, code: id, name: id, credits: 5, categoryId: id + '_category', courseType: 'elective',
  suggestedSemester: null, hours: { total: null, theory: null, experiment: null, practice: null, labor: null },
  minor: null, secondMajor: null, notes: '', ...evidence,
})
function fixture() {
  return { schemaVersion: 3, plans: [{
    name: '测试方案', major: '测试专业', majorCode: null, version: null, applicableYear: null,
    trainingType: '本科', degree: null, durationYears: 4, totalRequiredCredits: 10,
    categories: ['a', 'b'].map(id => ({ id: id + '_category', name: id, parentId: null, requiredCredits: 5, countsTowardTotal: true, description: '', ...evidence })),
    courses: ['a', 'b'].map(course),
    coursePools: ['a', 'b'].map(id => ({ id: id + '_pool', name: id, categoryIds: [], courseIds: [id], ...evidence })),
    creditTransfers: [{ id: 'transfer', fromPoolId: 'a_pool', whenPoolSelected: 'b_pool', toCategoryId: 'b_category', counting: 'once', ...evidence }],
    rules: [{ id: 'rule', name: '组合规则', scope: 'major', modality: 'required', condition: '测试', ...evidence,
      expression: { op: 'AND', label: '全部要求', children: [
        { op: 'OR', label: '任一方向', children: ['a', 'b'].map(id => ({ op: 'CREDITS', label: id, min: 5, selector: select([id + '_pool']) })) },
        { op: 'CHOOSE', label: '选两门', min: 2, max: 2, children: ['a', 'b'].map(id => ({ op: 'COURSE', label: id, courseId: id })) },
      ] },
    }], issues: [],
  }] }
}
const document = { blocks: [{ locator: 'word:p1', text: '原文' }] }
const check = (result) => validateResult(result, schema, document)

test('递归 AND/OR/CHOOSE、课程池和双向条件引用可以校验', () => {
  assert.equal(check(fixture()).valid, true)
})
test('深层节点的无效引用和空集合不能通过', () => {
  const invalidCourse = fixture()
  invalidCourse.plans[0].rules[0].expression.children[1].children[0].courseId = 'missing'
  assert.ok(check(invalidCourse).errors.some(error => error.includes('missing')))
  const empty = fixture()
  empty.plans[0].rules[0].expression.children[0].children[0].selector.poolIds = []
  assert.ok(check(empty).errors.some(error => error.includes('集合为空')))
})
test('选取上下限、抵用池和原文位置都需要有效', () => {
  for (const mutate of [
    plan => { plan.rules[0].expression.children[1].max = 1 },
    plan => { plan.rules[0].expression.children[1].min = 3 },
    plan => { plan.creditTransfers[0].fromPoolId = 'missing' },
    plan => { plan.creditTransfers[0].sourceIds = ['word:p99'] },
  ]) { const result = fixture(); mutate(result.plans[0]); assert.equal(check(result).valid, false) }
})
test('选用一个分支统一为 OR，原始模型对象和多分支选择保持不变', () => {
  const input = fixture()
  const choice = input.plans[0].rules[0].expression.children[0]
  choice.op = 'CHOOSE'; choice.min = 1; choice.max = 1
  const { result, changes } = normalizeRules(input)
  assert.equal(changes.length, 1)
  assert.equal(result.plans[0].rules[0].expression.children[0].op, 'OR')
  assert.equal(result.plans[0].rules[0].expression.children[1].op, 'CHOOSE')
  assert.equal(input.plans[0].rules[0].expression.children[0].op, 'CHOOSE')
  assert.equal(check(result).valid, true)
})
