import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { parseGradeFile } from '../../src/services/imports/gradeParser.ts'
import { createTranscriptAttempts, effectiveCourseAttempts, failedCourseAttempts, groupAttempts, isDeferredAttempt, summarizeTranscript } from '../../src/services/transcript.ts'

globalThis.DOMParser = DOMParser
const header = ['学年', '学期', '课程代码', '课程名称', '学分', '成绩', '绩点', '成绩性质', '是否成绩作废', '学号']
const makeFile = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer })
const txt = rows => makeFile('grades.txt', Buffer.from([header, ...rows].map(row => row.join('\t')).join('\r\n')))
const row = (score, point, term = '1', invalid = '否', code = 'C001', credits = '3') => ['2023-2024', term, code, 'Example', credits, String(score), String(point), '正常考试', invalid, 'S1']

test('每次考试分别保留；最高分对应的学分和绩点用于汇总，晚于最高分的低分不会覆盖', async () => {
  const records = await parseGradeFile(txt([row(90,4, '1','否','C001','3'), row(70,5,'3','否','C001','4'), row(90,4,'1','否','C001','3')]))
  assert.equal(records.length,3); assert.equal(new Set(records.map(row=>row.id)).size,3)
  const groups=groupAttempts(createTranscriptAttempts(records, [], ''))
  assert.equal(groups[0].attempts.length,3); assert.equal(groups[0].best.maximumGrade,90)
  const stats=summarizeTranscript(createTranscriptAttempts(records, [], ''))
  assert.equal(stats.earnedCredits,3); assert.equal(stats.gpa,4); assert.equal(stats.passedAverage,90)
  assert.equal(createTranscriptAttempts(records, [], '')[1].gradeSemester,3)
})

test('未通过清单每门仅显示最高失败成绩；存在通过记录时整门移出，原始历史保留',async()=>{
  const records=await parseGradeFile(txt([row(30,0),row(55,0,'2'),row(75,2.5,'3','否','OTHER')]))
  const attempts=createTranscriptAttempts(records,[],'')
  const before=JSON.stringify(attempts)
  assert.equal(failedCourseAttempts(attempts).length,1)
  assert.equal(failedCourseAttempts(attempts)[0].maximumGrade,55)
  const passed=createTranscriptAttempts([{...records[0],id:'passed',grade:'80',gradePoint:3}],[],'')[0]
  assert.equal(failedCourseAttempts([...attempts,passed]).length,0)
  assert.equal(JSON.stringify(attempts),before)
})

test('同名异码、同码异名按已有方案对应合并；仅名称相同的无关课程不擅自合并',async()=>{
  const records=await parseGradeFile(txt([row(45,0),row(52,0,'2','否','OLD')]))
  const catalog=[{id:'target',code:'C001',name:'Example',credits:3,categoryId:'cat'}]
  const attempts=createTranscriptAttempts(records,catalog,'')
  assert.equal(failedCourseAttempts(attempts).length,1)
  assert.equal(failedCourseAttempts(attempts)[0].maximumGrade,52)
  attempts[1].outcome='passed';attempts[1].maximumGrade=80
  assert.equal(failedCourseAttempts(attempts).length,0)
  const unrelated=createTranscriptAttempts(records,[],'')
  assert.equal(failedCourseAttempts(unrelated).length,2)
})

test('作废通过成绩不能消除有效未通过课程，缓考也不列入未通过清单',async()=>{
  const records=await parseGradeFile(txt([row(50,0),row(90,4,'2','是'),row('缓考',0,'3','否','OTHER')]))
  const attempts=createTranscriptAttempts(records,[],'')
  assert.equal(failedCourseAttempts(attempts).length,1)
  assert.equal(failedCourseAttempts(attempts)[0].maximumGrade,50)
})
test('作废成绩和缓考不参与汇总，真实 0 分仍参与绩点加权', async () => {
  const records=await parseGradeFile(txt([row(100,5,'1','是'), row('缓考',0), row(0,0,'3')]))
  const stats=summarizeTranscript(createTranscriptAttempts(records, [], ''))
  assert.equal(stats.recordCount,3);assert.equal(stats.invalidCount,1);assert.equal(stats.gpa,0);assert.equal(stats.earnedCredits,0)
})

test('缓考保留原记录并标记为未出分，后续多次成绩仍只取最高分', async () => {
  const records=await parseGradeFile(txt([row('缓考',0),row(84,3.4,'2'),row(72,2.2,'3')]))
  const attempts=createTranscriptAttempts(records,[],'')
  assert.equal(attempts.length,3);assert.equal(attempts[0].gradeDisplay,'缓考')
  assert.equal(attempts[0].outcome,'in_progress');assert.equal(attempts[0].maximumGrade,null);assert.equal(attempts[0].gradePoint,null)
  assert.equal(isDeferredAttempt(attempts[0]),true)
  assert.equal(effectiveCourseAttempts(attempts).length,2)
  const stats=summarizeTranscript(attempts)
  assert.equal(stats.recordCount,3);assert.equal(stats.passedAverage,84);assert.equal(stats.gpa,3.4);assert.equal(stats.earnedCredits,3)
})

test('仅缓考不计通过或绩点；实际缓考考试的数值分数（含零分）照常计算', async () => {
  const records=await parseGradeFile(txt([row('缓考',0)]))
  const pending=createTranscriptAttempts(records,[],'')
  assert.equal(summarizeTranscript(pending).gpa,null);assert.equal(summarizeTranscript(pending).earnedCredits,0)
  const actual=createTranscriptAttempts([{...records[0],grade:'0',examType:'缓考'},{...records[0],id:'other',code:'OTHER',grade:'85',gradePoint:3.5,examType:'缓考',gradeNote:'缓考'}],[],'')
  assert.equal(actual[0].outcome,'failed');assert.equal(actual[0].maximumGrade,0)
  assert.equal(actual[1].outcome,'passed');assert.equal(actual[1].maximumGrade,85)
  const placeholder=createTranscriptAttempts([{...records[0],grade:'0',gradeNote:'缓考'}],[],'')[0]
  assert.equal(placeholder.outcome,'in_progress');assert.equal(placeholder.maximumGrade,null)
})
test('同课号学分不一致保留待核对，同名异码自动对应并标记；同一方案课程只汇总一次', async () => {
  const records=await parseGradeFile(txt([row(80,3),row(90,4,'1','否','C002')]))
  const plan=[{id:'p1',code:'C001',name:'Example',credits:4,categoryId:'cat'}]
  const attempts=createTranscriptAttempts(records,plan,'')
  assert.equal(attempts[0].transcriptMatch,'review');assert.equal(attempts[1].transcriptMatch,'name_match');assert.equal(attempts[1].codeMismatchPending,true)
  assert.equal(summarizeTranscript(attempts).courseCount,2)
  attempts.forEach(attempt=>{attempt.recognizedCourseId='p1'})
  assert.equal(summarizeTranscript(attempts).courseCount,1);assert.equal(summarizeTranscript(attempts).gpa,4)
})
test('UTF-16、空字段及带引号的字段内换行可读取，混入多个学生和错误数字会被拒绝', async () => {
  const lines=[header,row(80,3)];lines[1][3]='"Example\nCourse"'
  const records=await parseGradeFile(makeFile('grades.txt',Buffer.from('\uFEFF'+lines.map(row=>row.join('\t')).join('\r\n'),'utf16le')))
  assert.equal(records[0].name,'Example\nCourse')
  const other=row(80,3);other[9]='S2'
  await assert.rejects(parseGradeFile(txt([row(80,3),other])),/多个学生/)
  await assert.rejects(parseGradeFile(txt([row(-1,0)])),/小于 0/)
})
test('Excel 稀疏单元格、富文本与重复课程正常解析', async () => {
  const zip=new JSZip(), ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rows=[header,row(86,3.6),row(72,2.2,'3')]
  zip.file('xl/worksheets/sheet1.xml',`<worksheet xmlns="${ns}"><sheetData>${rows.map((row,i)=>`<row r="${i+1}">${row.map((cell,j)=>`<c r="${String.fromCharCode(65+j*2)}${i+1}" t="inlineStr"><is>${cell==='Example'?'<r><t>Exam</t></r><r><t>ple</t></r>':'<t>'+cell+'</t>'}</is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`)
  const records=await parseGradeFile(makeFile('grades.xlsx',await zip.generateAsync({type:'uint8array'})))
  assert.equal(records.length,2);assert.equal(records[0].gradePoint,3.6)
})
test('DBF 按字段字节宽度解码 GBK 中文表头，处理截短的作废列和删除记录', async () => {
  const fields=[['d1a7c4ea','2023-2024'],['d1a7c6da','3'],['bfceb3ccb4fac2eb','C001'],['bfceb3ccc3fbb3c6','Example'],['d1a7b7d6','3'],['b3c9bca8','88'],['bca8b5e3','3.8'],['cac7b7f1b3c9bca8','1']]
  const h=32+32*fields.length+1,len=1+16*fields.length,b=Buffer.alloc(h+len,32)
  b.fill(0,0,h);b[0]=3;b.writeUInt32LE(1,4);b.writeUInt16LE(h,8);b.writeUInt16LE(len,10)
  fields.forEach(([name,value],i)=>{Buffer.from(name,'hex').copy(b,32+i*32);b[32+i*32+11]=67;b[32+i*32+16]=16;b.write(value,h+1+i*16,'ascii')});b[h-1]=13
  const records=await parseGradeFile(makeFile('grades.dbf',b))
  assert.equal(records[0].invalid,true);assert.equal(records[0].term,'3');assert.equal(records[0].gradePoint,3.8)
  const deleted=Buffer.from(b);deleted[h]=42;deleted.fill(32,h+1+7*16,h+1+8*16);assert.equal((await parseGradeFile(makeFile('deleted.dbf',deleted)))[0].invalid,true)
  const broken=Buffer.from(b);broken.writeUInt32LE(2,4);await assert.rejects(parseGradeFile(makeFile('broken.dbf',broken)),/长度或记录数/)
})

test('常见表头别名按字段语义映射，与专业、表格列序无关；重复语义列明确拒绝，不静默覆盖', async () => {
  const names = ['课程成绩', '课程名称', '课程编号', '课程学分', '修读学期', '学年度', '课程绩点', '学生学号', '学生姓名']
  const bytes = Buffer.from([names.join('\t'), ['83', '另一学院课程', 'ZZ-OTHER', '2.5', '2', '2026-2027', '3.3', '26123456', '测试学生'].join('\t')].join('\n'))
  const records = await parseGradeFile(makeFile('other.txt', bytes))
  assert.equal(records[0].code, 'ZZ-OTHER'); assert.equal(records[0].credits, 2.5); assert.equal(records[0].grade, '83')
  assert.equal(records[0].rawFields['学号'], '26123456')
  const duplicate = Buffer.from([['总评成绩', ...header].join('\t'), ['99', ...row(40, 0)].join('\t')].join('\n'))
  await assert.rejects(parseGradeFile(makeFile('ambiguous.txt', duplicate)), /重复字段：成绩/)
})
