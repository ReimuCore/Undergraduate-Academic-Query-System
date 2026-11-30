import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCourseCompositions, completionRules } from '../../src/services/imports/courseComposition.ts'
import { createTranscriptAttempts, effectiveCourseAttempts, summarizeTranscript } from '../../src/services/transcript.ts'
import { enrichImportedData } from '../../src/services/imports/classification.ts'
import { evaluateStructuredPlan, structuredCategoryStates } from '../../src/services/structuredAudit.ts'

function fixture(id = 'ARBITRARY-ID', categoryId = 'department-required', credit = 2, title = '形势与政策教育') {
  const categories = [{ id: 'independent-root', name: '培养要求', parentId: null, requiredCredits: credit, countsTowardTotal: false }, { id: categoryId, name: '任意学院公共课程', parentId: 'independent-root', requiredCredits: credit, countsTowardTotal: true }]
  const course = { id, code: 'NEW-CODE-' + id, name: title, categoryId, credits: credit, creditsKnown: true, courseType: 'required', suggestedSemester: '', groupId: null }
  const structured = { courses: structuredClone([course]), categories: structuredClone(categories), rules: [], issues: [], coursePools: [], creditTransfers: [] }
  return { courses: [course], categories, structured, rules: [], rootCategoryId: categories[0].id, sources: [{ isDemo: false }], totalRequiredCredits: credit }
}
function record(index, grade = '80', overrides = {}) {
  return { id: 'record-' + index + '-' + grade, code: 'UNRELATED-' + index, name: '形势与政策(' + index + ')', credits: 0, grade, gradePoint: null,
    academicYear: '2025-2026', term: '1', sourceCategory: '任意课程类别', examType: '正常考试', invalid: false, ...overrides }
}
const records = (count = 8) => Array.from({ length: count }, (_, index) => record(index + 1))
function importRows(plan, input, definitions) {
  const rows = createTranscriptAttempts(input, plan.courses, 'generic-grades.txt')
  applyCourseCompositions(plan, rows, definitions)
  enrichImportedData(plan, rows)
  return rows
}

test('生成8项必修分支，不固定课号、分类ID或2学分；不改写模型原始结构和原始成绩数量', () => {
  for (const credit of [1, 2, 3.5]) {
    const plan = fixture('custom-' + credit, 'faculty-' + credit, credit), raw = JSON.stringify(plan.structured), rows = importRows(plan, records())
    const aggregate = plan.courses.find(course => course.completionChildIds)
    assert.equal(aggregate.completionChildIds.length, 8)
    assert.equal(plan.categories.find(category => category.completionCourseId)?.parentId, 'faculty-' + credit)
    assert.equal(rows.length, 8); assert.equal(JSON.stringify(plan.structured), raw)
    assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, credit)
    assert.equal(effectiveCourseAttempts(rows, plan).filter(row => row.derivedFromCourseIds).length, 1)
    assert.equal(summarizeTranscript(rows, plan).earnedCredits, credit)
  }
})

test('缺一项、任一项不及格或作废都不能完成总课；不把一个分项最高分当成总课分数', () => {
  for (const input of [records(7), records().map((r, i) => i === 7 ? record(8, '59') : r), records().map((r, i) => i === 7 ? record(8, '99', { invalid: true }) : r)]) {
    const plan = fixture(), rows = importRows(plan, input), result = evaluateStructuredPlan(plan, rows)
    assert.equal(result.graduationCredits, 0)
    assert.equal(result.evaluations.get(plan.rules.find(rule => rule.completionCourseId).id).status, 'unmet')
    assert.equal(effectiveCourseAttempts(rows, plan).some(row => row.derivedFromCourseIds), false)
    assert.equal(summarizeTranscript(rows, plan).earnedCredits, 0)
  }
})

test('每项多次考试取最高分，8个编号各通过一次；不按记录条数或总分平均判断', () => {
  const plan = fixture(), input = [...records(7), record(1, '100', { id: 'repeat' })], rows = importRows(plan, input)
  assert.equal(rows.length, 8); assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 0)
  rows.push(...createTranscriptAttempts([record(8, '40'), record(8, '61', { examType: '重修' })], plan.courses, ''))
  enrichImportedData(plan, rows)
  assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 2)
  assert.equal(rows.length, 10); assert.equal(rows.find(row => row.maximumGrade === 40).maximumGrade, 40)
})

test('没有教务总评时只派生通过及总课学分，不伪造总分或绩点；教务总评存在时只计一次', () => {
  const plan = fixture(), rows = importRows(plan, records())
  const derived = effectiveCourseAttempts(rows, plan).find(row => row.derivedFromCourseIds)
  assert.equal(derived.maximumGrade, null); assert.equal(derived.gradePoint, null); assert.equal(summarizeTranscript(rows, plan).gpa, null)
  const aggregate = plan.courses.find(course => course.completionChildIds)
  rows.push(...createTranscriptAttempts([record(0, '88', { id: 'official', code: aggregate.code, name: aggregate.name, credits: 2, gradePoint: 3.8 })], plan.courses, ''))
  assert.equal(effectiveCourseAttempts(rows, plan).some(row => row.derivedFromCourseIds), false)
  assert.equal(summarizeTranscript(rows, plan).earnedCredits, 2); assert.equal(summarizeTranscript(rows, plan).gpa, 3.8)
  rows.splice(rows.findIndex(row => row.courseName === '形势与政策(8)'), 1)
  assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 0)
  assert.equal(summarizeTranscript(rows, plan).earnedCredits, 0)
})

test('不同课号的同一个编号合并为同一项；中文、全角与罗马序号可对应，不按课号尾数推断', () => {
  const plan = fixture(), input = records().map((r, i) => ({ ...r, code: 'RANDOM' + (99 - i), name: ['形势与政策（一）', '形势与政策（２）', '形势与政策教育(III)', '形势与政策四', '形势与政策Ⅴ', '形势与政策6', '形势与政策（七）', '形势与政策8'][i] }))
  const rows = importRows(plan, [...input, { ...input[0], id: 'alias', code: 'OTHER-CODE', grade: '95' }])
  assert.equal(rows.length, 9); assert.equal(rows[0].recognizedCourseId, rows[8].recognizedCourseId)
  assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 2)
})

test('重复刷新、序列化及导入不重复创建分类、课程和必修规则；缺失编号不编造课号', () => {
  const plan = fixture(), rows = importRows(plan, records(5))
  const before = JSON.stringify({ plan, rows }); enrichImportedData(plan, rows); assert.equal(JSON.stringify({ plan, rows }), before)
  const restored = JSON.parse(before); enrichImportedData(restored.plan, restored.rows); assert.equal(JSON.stringify(restored), before)
  const missing = plan.courses.find(course => course.name === '形势与政策（8）')
  assert.equal(missing.code, ''); assert.equal(missing.studyStatus ?? 'not_taken', 'not_taken')
  assert.equal(structuredCategoryStates(plan, evaluateStructuredPlan(plan, rows)).get(missing.categoryId).status, 'unmet')
})

test('其他总课可配置不同名称、分项数量和学分；无对应总课的方案保持原样', () => {
  const plan = fixture('lab', 'practice-modules', 4.5, '实践总评')
  const definition = [{ id: 'practice', aggregateNames: ['实践总评'], componentBaseNames: ['实践模块'], componentCount: 3 }]
  const rows = importRows(plan, records(3).map((r, i) => ({ ...r, name: '实践模块(' + (i + 1) + ')' })), definition)
  assert.equal(plan.courses.find(course => course.completionChildIds).completionChildIds.length, 3)
  assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 4.5); assert.equal(completionRules(plan)[0].expression.children.length, 3)
  const other = fixture('other', 'another', 3, '不相关课程'), before = JSON.stringify(other)
  applyCourseCompositions(other, [])
  assert.equal(JSON.stringify(other), before)
})

test('人工留空和人工对应优先；多个同名总课不猜测、不批量套用一个方案', () => {
  const plan = fixture(), rows = importRows(plan, records())
  rows[0].transcriptMatch = 'manual'; rows[0].recognizedCourseId = null; rows[0].recognitionStatus = 'pending'
  enrichImportedData(plan, rows); assert.equal(rows[0].recognizedCourseId, null); assert.equal(evaluateStructuredPlan(plan, rows).graduationCredits, 0)
  const duplicate = fixture(); duplicate.courses.push({ ...duplicate.courses[0], id: 'other-total', code: 'another-code' })
  applyCourseCompositions(duplicate, [])
  assert.equal(duplicate.courses.length, 2); assert.equal(duplicate.categories.length, 2)
})
