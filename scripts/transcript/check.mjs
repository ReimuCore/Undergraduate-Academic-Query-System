import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { parseGradeFile } from '../../src/services/imports/gradeParser.ts'
import { createTranscriptAttempts, summarizeTranscript } from '../../src/services/transcript.ts'

globalThis.DOMParser = DOMParser
const { values } = parseArgs({ options: { folder: { type: 'string' }, plan: { type: 'string' } } })
if (!values.folder) throw new Error('用法：npm run transcript:check -- --folder 成绩单目录 [--plan result.json]')
const plans = values.plan ? JSON.parse(await readFile(values.plan, 'utf8')).plans : []
const output = path.resolve('.local/transcript-check', new Date().toISOString().replace(/[:.]/g, '-'))
await mkdir(output, { recursive: true })
let reference
const files = []
for (const filename of (await readdir(values.folder)).filter(file => /\.(xlsx|dbf|txt)$/i.test(file))) {
  const bytes = await readFile(path.join(values.folder, filename))
  const records = await parseGradeFile({ name: filename, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
  const normalized = records.map(({ rawFields: _raw, ...row }) => row)
  if (reference) assert.deepEqual(normalized, reference, '不同格式导出的成绩内容不一致：' + filename)
  else reference = normalized
  const attempts = createTranscriptAttempts(records, [], filename)
  const summary = summarizeTranscript(attempts)
  await writeFile(path.join(output, filename.replace(/\.[^.]+$/, '') + '.json'), JSON.stringify({ records, summary }, null, 2))
  files.push({ filename, summary })
  console.log(filename + '：' + summary.recordCount + ' 条记录，' + summary.courseCount + ' 门课程，' + summary.repeatCourseCount + ' 门有多次成绩')
}
if (!files.length) throw new Error('未找到支持的成绩单文件')
const matches = plans.map(plan => {
  const attempts = createTranscriptAttempts(reference, plan.courses, '')
  return { plan: plan.name, matched: new Set(attempts.filter(row => row.transcriptMatch === 'matched').map(row => row.courseCode)).size,
    outside: new Set(attempts.filter(row => row.transcriptMatch === 'outside_plan').map(row => row.courseCode)).size,
    review: new Set(attempts.filter(row => row.transcriptMatch === 'review').map(row => row.courseCode)).size }
})
await writeFile(path.join(output, 'report.json'), JSON.stringify({ equivalent: true, files, matches }, null, 2))
console.log('三种格式逐条对照一致。结果目录 ' + output)
