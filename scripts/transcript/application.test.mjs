import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { IMPORT_REVISION } from '../../src/services/imports/classification.ts'

let server, academic, personal, repository, studentService, validation, calculator
const storage = new Map()
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
before(async () => {
  server = await createServer({ configFile: false, resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } }, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' })
  academic = await server.ssrLoadModule('/src/services/academicAudit.ts')
  personal = await server.ssrLoadModule('/src/services/imports/personalState.ts')
  repository = await server.ssrLoadModule('/src/services/repository.ts')
  studentService = await server.ssrLoadModule('/src/services/studentService.ts')
  validation = await server.ssrLoadModule('/src/utils/validate.ts')
  calculator = await server.ssrLoadModule('/src/services/auditCalculator.ts')
})
after(async () => { await server?.close() })

function fixture(credit = 2, categoryId = 'random-category', courseId = 'random-aggregate') {
  const categories = [{ id: 'root-x', name: '本科要求', parentId: null, requiredCredits: credit + 3, countsTowardTotal: false, showCreditValues: true }, { id: categoryId, name: '公共课程模块', parentId: 'root-x', requiredCredits: credit + 3, countsTowardTotal: true, showCreditValues: true }]
  const courses = [{ id: 'normal-required', code: 'NORMAL', name: '独立必修课', credits: 3, creditsKnown: true, categoryId, courseType: 'required', suggestedSemester: '2024-2025 第1学期' }, { id: courseId, code: 'TOTAL', name: '形势与政策教育', credits: credit, creditsKnown: true, categoryId, courseType: 'required', suggestedSemester: '2024-2025 第2学期' }]
  return { id: 'plan-x', name: '另一专业培养方案', major: '测试专业', applicableYear: '2026', version: 'v1', status: 'confirmed', rootCategoryId: 'root-x', totalRequiredCredits: credit + 3, categories, courses, groups: [], rules: [], sources: [{ id: 'real-source', fileName: 'other.docx', location: '课程表', isDemo: false }], structured: { categories: structuredClone(categories), courses: structuredClone(courses), rules: [], coursePools: [], creditTransfers: [], issues: [] } }
}
function records(count = 8, student = '26123456') {
  const record = (code, name, credits, overrides = {}) => ({ id: code, code, name, credits, academicYear: '2024-2025', term: '1', grade: '80', gradePoint: 3, examType: '正常考试', invalid: false, sourceCategory: '公共课程', rawFields: student ? { 学号: student, 姓名: '测试学生' } : {}, ...overrides })
  return [record('NORMAL', '独立必修课', 3), ...Array.from({ length: count }, (_, i) => record('UNRELATED-CODE-' + i, '形势与政策(' + (i + 1) + ')', 0))]
}

test('必修审核忽略已有实际成绩的旧缓考，后续零分判未通过，不保留成绩待确认',()=>{
  for(const structured of [false,true])for(const score of [0,85]){
    const plan=fixture()
    if(!structured)delete plan.structured
    plan.rules.push({id:'normal-rule',type:'required_courses',name:'必修课程',categoryId:plan.courses[0].categoryId,courseIds:['normal-required'],requiredValue:1})
    const normal=records(0)[0]
    const state=personal.createTranscriptState(plan,[{...normal,id:'deferred',grade:'缓考',gradePoint:0},{...normal,id:'actual',grade:String(score),gradePoint:score===0?0:3.5,term:'2'}],'grades.txt','',null)
    const report=calculator.calculateAudit({student:state.student,plan:state.plans[0],attempts:state.attempts,recordsVersion:1})
    const check=report.ruleResults.find(rule=>rule.ruleId==='normal-rule').courseChecks[0]
    assert.equal(check.state,score>=60?'completed':'missing')
    assert.equal(state.attempts.length,2)
    const old=state.attempts.find(row=>row.id==='deferred')
    assert.equal(old.outcome,'in_progress');assert.equal(old.gradePoint,null)
  }
})

test('分类同时含直属课程和子分类时阶段目标不漏算，任意课号、分类ID和总课学分均有效', () => {
  for (const credits of [1, 2, 4.5]) {
    const state = personal.createTranscriptState(fixture(credits, 'category-' + credits, 'aggregate-' + credits), records(), 'grades.txt', '', null)
    const audit = academic.calculateAcademicAudit(state.plans[0], state.attempts, '2026-2027')
    assert.equal(audit.stage.target, 3 + credits)
    assert.equal(audit.graduation.earned, 3 + credits)
    const incomplete = personal.createTranscriptState(fixture(credits), records(7), 'grades.txt', '', null)
    const pending = academic.calculateAcademicAudit(incomplete.plans[0], incomplete.attempts, '2026-2027')
    assert.equal(pending.stage.target, 3 + credits); assert.equal(pending.graduation.earned, 3)
    assert.ok(pending.backlog.some(row => row.courseName === '形势与政策教育'))
  }
})

test('档案保存、切换、重命名及旧档案迁移保留原始成绩，不持久化派生总评或重复生成分支', () => {
  storage.clear(); repository.selectProfile(null)
  const original = personal.createTranscriptState(fixture(), records(), 'grades.txt', '原档案', null)
  const saved = studentService.saveImportedProfile(original)
  assert.throws(() => studentService.saveImportedProfile(original), /该档案已保存/)
  assert.equal(studentService.listProfiles().length, 1)
  assert.equal(saved.attempts.length, 9); assert.equal(saved.report.summary.recognizedCredits, 5)
  assert.ok(saved.attempts.every(row => !row.derivedFromCourseIds))
  assert.equal(saved.report.summary.courseCounts.catalog, 9) // 普通必修1 + 组成总课的8项，不把总课再算一门。
  const next = studentService.saveImportedProfile(personal.createTranscriptState(saved.plans[0], records(7), 'again.txt', '新档案', null, saved.attempts))
  assert.equal(next.attempts.length, 8); assert.equal(next.report.summary.recognizedCredits, 3)
  assert.equal(studentService.listProfiles().length, 2)
  const restored = studentService.switchProfile(saved.student.id)
  assert.equal(restored.attempts.length, 9); assert.equal(restored.report.summary.recognizedCredits, 5)
  const renamed = studentService.updateImportedProfileInfo('改名')
  assert.deepEqual(renamed.attempts, restored.attempts)
  const profiles = JSON.parse(localStorage.getItem('uaqs.academic.profiles.v1'))
  profiles.profiles[0].importRevision = 6
  localStorage.setItem('uaqs.academic.profiles.v1', JSON.stringify(profiles))
  const migrated = studentService.switchProfile(saved.student.id)
  assert.equal(migrated.importRevision, IMPORT_REVISION); assert.equal(migrated.attempts.length, 9)
  assert.equal(migrated.plans[0].categories.filter(category => category.completionCourseId).length, 1)
  assert.equal(migrated.plans[0].courses.filter(course => course.completionParentId).length, 8)
  studentService.removeImportedProfile(next.student.id)
  assert.equal(studentService.listProfiles().length, 1)
})

test('只有双方学号明确且相同时才继承人工认定，不把另一学生或未知身份的对应关系带入新档案', () => {
  const previous = personal.createTranscriptState(fixture(), records(), 'old.txt', '', null)
  previous.attempts[0].transcriptMatch = 'manual'; previous.attempts[0].recognizedCourseId = null; previous.attempts[0].recognitionStatus = 'pending'
  for (const student of ['26123456', '26987654', '']) {
    const incoming = personal.createTranscriptState(previous.plans[0], records(8, student), 'new.txt', '', null, previous.attempts)
    assert.equal(incoming.attempts[0].recognizedCourseId, student === '26123456' ? null : 'normal-required')
  }
})

test('选修额度分类同时有直属课程和子模块时不重复累计父子额度与已获学分', () => {
  const plan = fixture()
  plan.categories = [
    { id: 'root-x', name: '培养要求', parentId: null, requiredCredits: 6, countsTowardTotal: false },
    { id: 'quota-x', name: '跨学院选修模块', parentId: 'root-x', requiredCredits: 6, countsTowardTotal: true, academicRole: 'general_elective' },
    { id: 'sub-x', name: '独立子模块', parentId: 'quota-x', requiredCredits: 3, countsTowardTotal: false },
  ]
  plan.courses = [
    { id: 'A', code: 'A', name: '父类选修', categoryId: 'quota-x', courseType: 'elective', credits: 7, suggestedSemester: '2024-2025 第1学期' },
    { id: 'B', code: 'B', name: '子类选修', categoryId: 'sub-x', courseType: 'elective', credits: 3, suggestedSemester: '2024-2025 第1学期' },
  ]
  plan.structured.categories = structuredClone(plan.categories); plan.structured.courses = structuredClone(plan.courses); plan.totalRequiredCredits = 6
  const input = plan.courses.map(course => ({ ...records(0)[0], id: course.id, code: course.code, name: course.name, credits: course.credits }))
  const state = personal.createTranscriptState(plan, input, 'quota.txt', '', null)
  const result = academic.calculateAcademicAudit(state.plans[0], state.attempts, '2026-2027')
  assert.equal(result.stage.target, 6); assert.equal(result.units[0].earned, 6)
  assert.equal(result.graduation.earned, 10) // 实际课程学分10，只记一次；阶段目标仍是父类要求6。
})

test('方案保存不要求虚构未支持规则或缺失的课程代码，也不强制毕业总学分等于嵌套类别额度之和', () => {
  const state = personal.createTranscriptState(fixture(), records(5), 'grades.txt', '', null), plan = state.plans[0]
  assert.ok(plan.courses.some(course => !course.code))
  assert.ok(plan.rules.every(rule => rule.type !== 'unsupported'))
  plan.categories.push({ id: 'overlapping', name: '交叉额度', parentId: plan.rootCategoryId, requiredCredits: 3, countsTowardTotal: true })
  assert.deepEqual(validation.validatePlan(plan), [])
  plan.courses.push({ ...plan.courses[0] })
  assert.ok(validation.validatePlan(plan).includes('存在重复的课程编号'))
})

test('缺少 structuredClone 的浏览器仍可初始化、导入、保存、切换和编辑档案', async (t) => {
  const plan = fixture(), input = records()
  const cloneDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'structuredClone')
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    Object.defineProperty(globalThis, 'structuredClone', cloneDescriptor)
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else delete globalThis.window
    storage.clear()
    repository.selectProfile(null)
  })
  Object.defineProperty(globalThis, 'structuredClone', { configurable: true, writable: true, value: undefined })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout } })
  storage.clear()
  repository.selectProfile(null)
  const empty = await studentService.loadState()
  assert.equal(empty.attempts.length, 0)
  empty.student.name = '只修改返回值'
  assert.notEqual((await studentService.loadState()).student.name, empty.student.name)

  const original = personal.createTranscriptState(plan, input, 'grades.txt', '兼容性档案', null)
  const saved = studentService.saveImportedProfile(original)
  original.attempts[0].courseName = '只修改导入草稿'
  assert.equal((await studentService.loadState()).attempts[0].courseName, '独立必修课')
  assert.equal(studentService.switchProfile(saved.student.id).student.name, '兼容性档案')
  assert.equal(studentService.updateImportedProfileInfo('已改名').student.name, '已改名')
  assert.equal(studentService.removeImportedProfile(saved.student.id).attempts.length, 0)
})
