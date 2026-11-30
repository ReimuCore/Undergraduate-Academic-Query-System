import test from 'node:test'
import assert from 'node:assert/strict'
import { createTranscriptAttempts, groupAttempts, summarizeTranscript } from '../../src/services/transcript.ts'
import { enrichImportedData, inheritManualMappings } from '../../src/services/imports/classification.ts'

const course = (n, overrides = {}) => ({ id: 'pe' + n, code: 'PE' + n, name: '体育（' + ['一', '二', '三', '四'][n - 1] + '）', credits: 1, creditsKnown: true, categoryId: 'common', courseType: 'required', suggestedSemester: '', ...overrides })
const record = (code, name, year = '2022-2023', term = '1', overrides = {}) => ({ id: code + '-' + year + '-' + term, code, name, credits: 1, academicYear: year, term, grade: '80', gradePoint: 3, examType: '正常考试', invalid: false, sourceCategory: '普通共同课', ...overrides })
const courses = () => [1, 2, 3, 4].map(n => course(n))
const plan = (catalog = courses()) => ({ categories: [{ id: 'common', name: '普通共同课', parentId: null }], courses: catalog, rules: [] })
const targets = rows => Object.fromEntries(rows.map(row => [row.courseCode, row.recognizedCourseId]))

test('体育项目按学期从体育一到四对应，输入行序不影响；不改写名称、课号、原始成绩', () => {
  const records = [record('B', '初级跆拳道', '2022-2023', '2'), record('D', '中级羽毛球', '2023-2024', '2'), record('A', '中级健美操'), record('C', '初级羽毛球', '2023-2024', '1')]
  const rows = createTranscriptAttempts(records, courses(), 'grades.txt')
  assert.deepEqual(targets(rows), { B: 'pe2', D: 'pe4', A: 'pe1', C: 'pe3' })
  assert.deepEqual(targets(createTranscriptAttempts([...records].reverse(), courses().reverse(), 'grades.txt')), targets(rows))
  rows.forEach((row, index) => {
    assert.equal(row.transcriptMatch, 'physical_education'); assert.equal(row.codeMismatchPending, false)
    assert.equal(row.courseName, records[index].name); assert.equal(row.courseCode, records[index].code); assert.equal(row.maximumGrade, 80)
  })
  assert.equal(summarizeTranscript(rows).earnedCredits, 4)
})

test('篮球、健体及常见项目可识别，目标支持中文、阿拉伯数字及罗马序号', () => {
  for (const name of ['跆拳道', '篮球', '健美操', '健体', '羽毛球', '初级篮球', '篮球（高级）', '公共体育：网球', '游泳Ⅰ', '体育保健']) {
    for (const target of ['体育（一）', '大学体育(1)', '公共体育Ⅰ', '体育与健康一']) {
      const rows = createTranscriptAttempts([record('A', name)], [course(1, { name: target })], '')
      assert.equal(rows[0].recognizedCourseId, 'pe1', name + ' → ' + target)
    }
  }
})

test('补考与重修按原课号归同一门，失败也占原位置；最高分仅计一次', () => {
  const records = [record('B', '篮球', '2022-2023', '2'), record('A', '跆拳道', '2023-2024', '1', { id: 'retake', grade: '92', gradePoint: 4.2, examType: '重修' }), record('A', '跆拳道', '2022-2023', '1', { grade: '50', gradePoint: 0 }), record('A', '跆拳道', '2022-2023', '2', { id: 'makeup', grade: '65', gradePoint: 1.5, examType: '补考' })]
  const rows = createTranscriptAttempts(records, courses(), '')
  assert.equal(rows.length, 4); assert.ok(rows.filter(row => row.courseCode === 'A').every(row => row.recognizedCourseId === 'pe1'))
  assert.equal(rows[0].recognizedCourseId, 'pe2'); assert.equal(rows[2].recognizedCredits, 0)
  assert.equal(groupAttempts(rows).find(group => group.best.courseCode === 'A').best.maximumGrade, 92)
  assert.equal(summarizeTranscript(rows).earnedCredits, 2)
})

test('作废记录不占体育序号、不参与学分；仅失败记录仍对应但不给学分', () => {
  const rows = createTranscriptAttempts([record('X', '篮球', '2021-2022', '1', { invalid: true, grade: '100' }), record('A', '健体', '2022-2023', '2', { grade: '40' })], courses(), '')
  assert.equal(rows[0].recognitionStatus, 'excluded'); assert.equal(rows[0].recognizedCourseId, null)
  assert.equal(rows[1].recognizedCourseId, 'pe1'); assert.equal(rows[1].recognizedCredits, 0)
  assert.equal(summarizeTranscript(rows).earnedCredits, 0)
})

test('原课号与同名明确对应优先，已占序号不被其他项目占用', () => {
  const rows = createTranscriptAttempts([record('OLD', '体育（二）', '2023-2024', '1'), record('PE3', '篮球', '2023-2024', '2'), record('A', '健体')], courses(), '')
  assert.deepEqual(targets(rows), { OLD: 'pe2', PE3: 'pe3', A: 'pe1' })
  assert.equal(rows[0].transcriptMatch, 'name_match'); assert.equal(rows[0].codeMismatchPending, true)
  assert.equal(rows[1].transcriptMatch, 'physical_education')
  const catalog = [...courses(), course(9, { id: 'basketball', code: 'B', name: '篮球' })]
  assert.equal(createTranscriptAttempts([record('OLD-B', '篮球')], catalog, '')[0].recognizedCourseId, 'basketball')
})

test('学分异常不自动认定，仍保留对应序号；明确课号异常也不会被其他项目顶替', () => {
  const rows = createTranscriptAttempts([record('A', '健体', '2022-2023', '1', { credits: 2 }), record('B', '篮球', '2022-2023', '2')], courses(), '')
  assert.equal(rows[0].recognizedCourseId, null); assert.equal(rows[0].transcriptMatch, 'review')
  assert.equal(rows[1].recognizedCourseId, 'pe2')
  const explicit = createTranscriptAttempts([record('PE1', '体育（一）', '2023-2024', '1', { credits: 2 }), record('B', '篮球')], courses(), '')
  assert.equal(explicit[0].recognizedCourseId, null); assert.equal(explicit[1].recognizedCourseId, 'pe2')
  assert.equal(createTranscriptAttempts([record('A', '健体')], [course(1, { creditsKnown: false })], '')[0].recognizedCourseId, null)
})

test('时间不明或仅有重修记录时保留待核对，不按文件顺序猜测', () => {
  for (const overrides of [{ academicYear: '' }, { term: '' }, { examType: '重修' }]) {
    const rows = createTranscriptAttempts([record('A', '篮球', '2022-2023', '1', overrides), record('B', '健体', '2022-2023', '2')], courses(), '')
    assert.ok(rows.every(row => row.recognizedCourseId === null && row.transcriptMatch === 'review'))
  }
})

test('同学期多门体育的顺序不明，保留该组及后续课程待核对', () => {
  const rows = createTranscriptAttempts([record('A', '篮球'), record('B', '健体', '2022-2023', '2'), record('C', '羽毛球', '2022-2023', '2'), record('D', '跆拳道', '2023-2024', '1')], courses(), '')
  assert.equal(rows[0].recognizedCourseId, 'pe1')
  assert.ok(rows.slice(1).every(row => row.recognizedCourseId === null && row.recognitionStatus === 'pending'))
})

test('超额、缺失首项、序号重复或断档时不虚构课程，不自动使用选修或成绩单附加条目', () => {
  const records = [record('A', '篮球'), record('B', '健体', '2022-2023', '2')]
  for (const catalog of [[course(2)], [course(1), course(1, { id: 'duplicate' })], [course(1, { importedExtra: true })], [course(1, { courseType: 'elective' })]]) {
    assert.ok(createTranscriptAttempts(records, catalog, '').every(row => row.recognizedCourseId === null))
  }
  const rows = createTranscriptAttempts(records, [course(1), course(3)], '')
  assert.equal(rows[0].recognizedCourseId, 'pe1'); assert.equal(rows[1].recognizedCourseId, null)
})

test('运动名包含在理论、管理或鉴赏课程中时不认作体育；公选体育不挤占必修体育', () => {
  for (const name of ['篮球裁判', '篮球鉴赏', '体育管理', '体育经济学', '运动营养', '体育史', '体育理论', '大学生心理健康', '羽毛球运动欣赏']) {
    assert.equal(createTranscriptAttempts([record('A', name)], courses(), '')[0].recognizedCourseId, null, name)
  }
  assert.equal(createTranscriptAttempts([record('A', '篮球', '2022-2023', '1', { sourceCategory: '通识选修课' })], courses(), '')[0].recognizedCourseId, null)
  assert.equal(createTranscriptAttempts([record('A', '篮球', '2022-2023', '1', { courseNature: '公选' })], courses(), '')[0].recognizedCourseId, null)
})

test('旧档案刷新后自动对应并填入类别路径，多次刷新保持一致；人工对应和人工留空保持优先', () => {
  const p = plan(), old = createTranscriptAttempts([record('A', '篮球'), record('B', '健体', '2022-2023', '2')], [], '')
  enrichImportedData(p, old)
  assert.deepEqual(targets(old), { A: 'pe1', B: 'pe2' }); assert.deepEqual(old[0].requirementGroupPath, ['普通共同课'])
  const before = JSON.stringify({ p, old }); enrichImportedData(p, old); assert.equal(JSON.stringify({ p, old }), before)
  old[0].transcriptMatch = 'manual'; old[0].recognizedCourseId = 'pe4'
  enrichImportedData(p, old); assert.equal(old[0].recognizedCourseId, 'pe4'); assert.equal(old[1].recognizedCourseId, 'pe1')
  old[0].recognizedCourseId = null; old[0].categoryId = ''; old[0].recognitionStatus = 'pending'
  enrichImportedData(p, old); assert.equal(old[0].recognizedCourseId, null); assert.equal(old[0].transcriptMatch, 'manual')
})

test('重新导入沿用人工体育对应，同课号的所有考试保持同一目标', () => {
  const p = plan(), previous = createTranscriptAttempts([record('A', '篮球')], p.courses, '')
  previous[0].transcriptMatch = 'manual'; previous[0].recognizedCourseId = 'pe3'
  const incoming = createTranscriptAttempts([record('A', '篮球'), record('A', '篮球', '2023-2024', '1', { id: 'retake', examType: '重修', grade: '90' }), record('B', '健体', '2022-2023', '2')], p.courses, '')
  inheritManualMappings(previous, incoming, p); enrichImportedData(p, incoming)
  assert.ok(incoming.filter(row => row.courseCode === 'A').every(row => row.recognizedCourseId === 'pe3' && row.transcriptMatch === 'manual'))
  assert.equal(incoming[2].recognizedCourseId, 'pe1')
  assert.equal(summarizeTranscript(incoming).earnedCredits, 2)
})

test('方案体育序列删除或源类别改为公选后撤回旧的自动对应，不保留虚假的已对应状态', () => {
  const p = plan(), rows = createTranscriptAttempts([record('A', '篮球')], p.courses, '')
  p.courses = []
  enrichImportedData(p, rows)
  assert.equal(rows[0].recognizedCourseId, null); assert.equal(rows[0].recognitionStatus, 'pending'); assert.equal(rows[0].transcriptMatch, 'review')
  const other = plan(), open = createTranscriptAttempts([record('B', '健体')], other.courses, '')
  open[0].sourceCourseCategory = '通识选修课'
  enrichImportedData(other, open)
  assert.equal(open[0].recognizedCourseId, null); assert.equal(open[0].transcriptMatch, 'review')
})
