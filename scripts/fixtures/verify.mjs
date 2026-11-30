import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { DOMParser } from '@xmldom/xmldom'
import { parseGradeFile } from '../../src/services/imports/gradeParser.ts'
import { createTranscriptAttempts, effectiveCourseAttempts, failedCourseAttempts, summarizeTranscript } from '../../src/services/transcript.ts'

globalThis.DOMParser = DOMParser
const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../测试数据/多学院测试'))
const report = []
const asFile = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer })
for (const entry of await fs.readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const dir = path.join(root, entry.name)
  const manifest = JSON.parse(await fs.readFile(path.join(dir, '数据来源与场景.json'), 'utf8'))
  const expected = JSON.parse(await fs.readFile(path.join(dir, '预期核对.json'), 'utf8'))
  const source = await fs.readFile(path.join(dir, path.basename(manifest.source)))
  assert.equal(createHash('sha256').update(source).digest('hex'), manifest.sourceHash)
  let reference
  for (const extension of ['xlsx', 'dbf', 'txt']) {
    const filename = '成绩单.' + extension
    const records = await parseGradeFile(asFile(filename, await fs.readFile(path.join(dir, filename))))
    assert.equal(records.length, expected.records)
    const comparable = records.map(({ rawFields, ...record }) => record)
    if (reference) assert.deepEqual(comparable, reference, `${entry.name} ${extension} 与 Excel 不一致`)
    else reference = comparable
    records.forEach((record, index) => {
      const input = manifest.attempts[index].fields
      assert.equal(record.code, input.课程代码)
      assert.equal(record.name, input.课程名称)
      assert.equal(record.grade, String(input.成绩))
      assert.equal(record.credits, input.学分)
      assert.equal(record.gradePoint, input.绩点 === '' ? null : input.绩点)
      assert.equal(record.rawFields.学号, manifest.student)
      assert.equal(record.rawFields.姓名, manifest.name)
    })
  }
  const courses = manifest.catalog.map(course => ({ id: course.code, code: course.code, name: course.name, credits: course.credits, creditsKnown: true, categoryId: course.category, courseType: course.elective ? 'elective' : 'required' }))
  const attempts = createTranscriptAttempts(reference, courses, 'fixture')
  const stats = summarizeTranscript(attempts)
  assert.equal(stats.recordCount, expected.records)
  assert.ok(Math.abs(stats.earnedCredits - expected.earnedTranscriptCredits) < 0.01)
  assert.ok(Math.abs(stats.passedAverage - expected.passedAverage) < 0.01)
  if (expected.gpa == null) assert.equal(stats.gpa, null)
  else assert.ok(Math.abs(stats.gpa - expected.gpa) < 0.01)
  const failed = failedCourseAttempts(attempts)
  if (entry.name.startsWith('01')) {
    assert.equal(stats.earnedCredits, 171)
    assert.equal(failed.length, 0)
    assert.equal(attempts.find(row => row.courseCode === 'WEBLEGACY01').recognizedCourseId, 'CST060')
    assert.ok(attempts.find(row => row.courseCode === 'MHC002').nameMismatchPending)
    assert.equal(attempts.filter(row => row.transcriptMatch === 'physical_education').length, 4)
    assert.equal(expected.bestScores.CST050, 82)
  } else if (entry.name.startsWith('02')) {
    assert.equal(expected.bestScores.TMC005, 68)
    assert.equal(expected.bestScores.TMC030, 82)
    assert.equal(expected.bestScores.MAT008, 74)
    assert.equal(expected.bestScores.ECO103, 0)
    assert.equal(failed.find(row => row.courseCode === 'ECO103').maximumGrade, 0)
    assert.ok(!failed.some(row => ['TMC005', 'MAT008', 'TMC006'].includes(row.courseCode)))
    assert.ok(!effectiveCourseAttempts(attempts).some(row => ['MAT008', 'ECO103'].includes(row.courseCode) && row.gradeNote === '缓考'))
    const selected = manifest.catalog.filter(course => course.elective && Object.hasOwn(expected.bestScores, course.code))
    const credits = selected.reduce((total, course) => total + course.credits, 0)
    assert.equal(credits, 42)
    assert.equal(selected.filter(course => course.group === '行业管理类选修课').reduce((total, course) => total + course.credits, 0), 2)
  } else {
    assert.equal(expected.bestScores.MAT022, 57)
    assert.equal(failed.filter(row => row.courseCode === 'MAT022').length, 1)
    assert.equal(failed.find(row => row.courseCode === 'STA003').maximumGrade, 0)
    assert.equal(attempts.find(row => row.courseCode === 'MAT024').transcriptMatch, 'review')
    assert.equal(attempts.find(row => row.courseCode === 'STA043OLD').recognizedCourseId, 'STA043')
    assert.deepEqual(attempts.filter(row => ['DAE001', 'DAE002'].includes(row.courseCode)).map(row => row.recognizedCourseId).sort(), ['DAE001', 'DAE002'])
    assert.equal(attempts.filter(row => ['DAE001', 'DAE002'].includes(row.courseCode)).reduce((total, row) => total + row.originalCredits, 0), 1)
  }
  report.push({ group: entry.name, formats: ['xlsx', 'dbf', 'txt'], records: stats.recordCount, earnedTranscriptCredits: stats.earnedCredits, passedAverage: stats.passedAverage, gpa: stats.gpa, result: '通过' })
}
assert.equal(report.length, 3)
await fs.writeFile(path.join(root, '格式校验结果.json'), JSON.stringify({ modelCalls: 0, groups: report }, null, 2))
console.log(JSON.stringify(report, null, 2))
