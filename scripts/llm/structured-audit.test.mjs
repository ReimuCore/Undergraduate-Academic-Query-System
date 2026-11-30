import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { curriculumImportPlugin } from './api.mjs'
import { evaluateStructuredPlan, ruleSelectionKey, findRuleExpression, structuredCategoryStates } from '../../src/services/structuredAudit.ts'

const selector = category => ({ kind: 'set', categoryIds: [category], courseIds: [], poolIds: [] })
const credits = (category, min) => ({ op: 'CREDITS', label: category, min, selector: selector(category) })
function fixture(expression, records = [{ id: 'a', credits: 6 }, { id: 'b', credits: 3 }]) {
  const courses = records.map(row => ({ id: row.id, code: row.id, name: row.id, credits: row.credits, categoryId: row.id, courseType: 'elective' }))
  const categories = ['root', ...records.map(row => row.id), 'other'].map(id => ({ id, name: id, parentId: id === 'root' ? null : 'root', requiredCredits: null, countsTowardTotal: id !== 'root' }))
  const rule = { id: 'r', name: '测试规则', scope: 'major', modality: 'required', expression, condition: '', sourceIds: [] }
  return { courses, categories, rootCategoryId: 'root', totalRequiredCredits: 9, ruleSelections: {}, structured: { courses, categories, rules: [rule], coursePools: [
    { id: 'pool-a', name: '方向A', categoryIds: ['a'], courseIds: [] }, { id: 'pool-b', name: '方向B', categoryIds: ['b'], courseIds: [] },
  ], creditTransfers: [], issues: [] } }
}
function attempt(id, score, credit, overrides = {}) {
  return { id: id + '-' + score, courseCode: id, courseName: id, originalCredits: credit, recognizedCourseId: id, recognizedCredits: credit,
    maximumGrade: score, gradePoint: (score - 50) / 10, outcome: score >= 60 ? 'passed' : 'failed', recognitionStatus: 'recognized', semester: '2023-2024 第1学期', gradeAcademicYear: '2023-2024', gradeSemester: 1, ...overrides }
}

test('缓考未出分不会覆盖后续通过或失败结果；单独缓考仍未完成',()=>{
  const plan=fixture({op:'COURSE',label:'必修课',courseId:'a'})
  const deferred=attempt('a',0,6,{id:'deferred',gradeDisplay:'缓考',maximumGrade:null,gradePoint:null,outcome:'in_progress',recognitionStatus:'unspecified'})
  assert.equal(evaluateStructuredPlan(plan,[deferred]).evaluations.get('r').status,'pending')
  for(const score of [0,86]){
    const report=evaluateStructuredPlan(plan,[deferred,attempt('a',score,6)])
    assert.equal(report.evaluations.get('r').status,score>=60?'met':'unmet')
  }
})
test('嵌套 OR 方向选择与跨方向抵用，学分只分配一次', () => {
  const expression = { op: 'AND', label: '组合', children: [{ op: 'OR', label: '方向二选一', children: [credits('a', 6), credits('b', 6)] }, credits('other', 3)] }
  const plan = fixture(expression)
  plan.structured.creditTransfers = [
    { id: 't1', fromPoolId: 'pool-b', whenPoolSelected: 'pool-a', toCategoryId: 'other', counting: 'once' },
    { id: 't2', fromPoolId: 'pool-a', whenPoolSelected: 'pool-b', toCategoryId: 'other', counting: 'once' },
  ]
  const rows = [attempt('a', 80, 6), attempt('b', 90, 3)]
  let result = evaluateStructuredPlan(plan, rows)
  assert.equal(result.evaluations.get('r').status, 'met'); assert.equal(result.graduationCredits, 9)
  assert.equal(result.categoryCredits.get('other'), 3); assert.equal(result.categoryCredits.get('b') ?? 0, 0)
  const key = ruleSelectionKey('r', [0]); plan.ruleSelections[key] = 1
  assert.equal(findRuleExpression(plan, key).op, 'OR')
  result = evaluateStructuredPlan(plan, rows)
  assert.equal(result.evaluations.get('r').status, 'unmet'); assert.equal(result.graduationCredits, 9); assert.equal(result.categoryCredits.get('other'), 6)
})
test('CHOOSE 选取指定数量，额外完成分支不会误判不通过', () => {
  const plan = fixture({ op: 'CHOOSE', label: '三选二', min: 2, max: 2, children: ['a', 'b', 'c'].map(courseId => ({ op: 'COURSE', label: courseId, courseId })) }, ['a', 'b', 'c'].map(id => ({ id, credits: 1 })))
  const result = evaluateStructuredPlan(plan, ['a', 'b', 'c'].map(id => attempt(id, 80, 1)))
  assert.equal(result.evaluations.get('r').status, 'met'); assert.equal(result.evaluations.get('r').actual, 2); assert.equal(result.graduationCredits, 3)
})

test('分类卡片不会因 OR 未选分支不满足而否定已经完成的方向', () => {
  const plan=fixture({op:'OR',label:'方向二选一',children:[credits('a',6),credits('b',6)]})
  plan.categories.push({id:'direction',name:'方向选修',parentId:'root',requiredCredits:6,countsTowardTotal:false,childOperator:'OR'})
  plan.categories.find(category=>category.id==='a').parentId='direction'
  plan.categories.find(category=>category.id==='b').parentId='direction'
  plan.rules=[{id:'r',categoryId:'direction',expression:plan.structured.rules[0].expression}]
  const result=evaluateStructuredPlan(plan,[attempt('a',80,6)])
  assert.equal(structuredCategoryStates(plan,result).get('direction').status,'met')
})
test('OR 另一分支即使不参与名义合计，其实际学分也不会被丢弃', () => {
  const plan = fixture({ op: 'OR', label: '方向', children: [credits('a', 6), credits('b', 6)] })
  plan.categories.push({ id: 'choice', name: '方向', parentId: 'root', childOperator: 'OR', countsTowardTotal: false })
  plan.categories.find(category => category.id === 'a').parentId = 'choice'
  plan.categories.find(category => category.id === 'b').parentId = 'choice'
  plan.categories.find(category => category.id === 'b').countsTowardTotal = false
  const result = evaluateStructuredPlan(plan, [attempt('b', 80, 6)])
  assert.equal(result.evaluations.get('r').status, 'met'); assert.equal(result.graduationCredits, 6)
})
test('等级或课程认定不明确、REVIEW、未知范围都保留待核对', () => {
  const plan = fixture({ op: 'COURSE', label: '课程A', courseId: 'a' })
  assert.equal(evaluateStructuredPlan(plan, [attempt('a', 80, 6, { recognizedCourseId: null, recognitionStatus: 'pending' })]).evaluations.get('r').status, 'pending')
  plan.structured.rules[0].expression = { op: 'REVIEW', label: '歧义', reason: '原文无法确定' }
  assert.equal(evaluateStructuredPlan(plan, []).evaluations.get('r').status, 'pending')
  plan.structured.rules[0].scope = 'unknown'
  assert.equal(evaluateStructuredPlan(plan, []).evaluations.get('r').status, 'pending')
})
test('重修只取最高成绩的学分；先修关系使用首次通过学期', () => {
  const plan = fixture({ op: 'PREREQUISITE', label: '先修', beforeCourseIds: ['a'], afterCourseIds: ['b'] })
  const rows = [attempt('a', 60, 6), attempt('a', 90, 4, { gradeSemester: 3, semester: '2023-2024 第3学期' }), attempt('b', 80, 3, { gradeSemester: 2, semester: '2023-2024 第2学期' })]
  const result = evaluateStructuredPlan(plan, rows)
  assert.equal(result.graduationCredits, 7); assert.equal(result.evaluations.get('r').status, 'met')
})
test('比例没有分母或分子超出分母集合时不自动判为通过', () => {
  const plan = fixture({ op: 'RATIO', label: '比例', minPercent: 50, numerator: selector('a'), denominator: selector('b') })
  assert.equal(evaluateStructuredPlan(plan, []).evaluations.get('r').status, 'pending')
  assert.equal(evaluateStructuredPlan(plan, [attempt('a', 80, 6), attempt('b', 80, 3)]).evaluations.get('r').status, 'pending')
})
test('上传接口的文件锁、跨站限制和类型校验在调用模型前生效', async () => {
  let middleware, calls = 0, begin, release
  const began = new Promise(resolve => { begin = resolve }), gate = new Promise(resolve => { release = resolve })
  const plugin = curriculumImportPlugin(async () => { calls++; begin(); await gate; return { result: 'ok' } })
  assert.equal(plugin.configureServer({ middlewares: { use(fn) { middleware = fn } } }), undefined)
  const server = createServer((request, response) => middleware(request, response, () => { response.writeHead(404); response.end() }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  try {
    const first = fetch(base + '/api/curriculum/import', { method: 'POST', headers: { 'X-File-Name': 'plan.docx', Origin: base }, body: 'file' })
    await began
    assert.equal((await fetch(base + '/api/curriculum/import', { method: 'POST', headers: { 'X-File-Name': 'plan.pdf', Origin: base }, body: 'file' })).status, 409)
    assert.equal((await fetch(base + '/api/curriculum/import', { method: 'POST', headers: { Origin: 'https://example.com' }, body: 'file' })).status, 403)
    release(); assert.equal((await first).status, 200)
    assert.equal((await fetch(base + '/api/curriculum/import', { method: 'POST', headers: { 'X-File-Name': 'plan.exe', Origin: base }, body: 'file' })).status, 422)
    assert.equal(calls, 1)
  } finally { release(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
})
