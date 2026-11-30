import test from 'node:test'
import assert from 'node:assert/strict'
import { assignableCategories, enrichImportedData, inheritManualMappings, enrollmentYearFromStudentNumber, inferStudentIdentity } from '../../src/services/imports/classification.ts'
import { createTranscriptAttempts, summarizeCourseHistory } from '../../src/services/transcript.ts'
import { evaluateStructuredPlan, structuredCategoryStates } from '../../src/services/structuredAudit.ts'

function fixture() {
  const categories = [
    { id:'root', name:'主修培养要求', parentId:null, requiredCredits:12, countsTowardTotal:false },
    { id:'general', name:'通识选修课', parentId:'root', requiredCredits:12, countsTowardTotal:true },
    { id:'literature', name:'“文学∙历史∙哲学”模块', parentId:'general', requiredCredits:1, countsTowardTotal:false },
    { id:'economic', name:'经济管理法律', parentId:'general', requiredCredits:1, countsTowardTotal:false },
    { id:'art', name:'公共艺术课', parentId:'general', requiredCredits:1, countsTowardTotal:false },
    { id:'history', name:'五史课程', parentId:'general', requiredCredits:1, countsTowardTotal:false },
    { id:'other', name:'通识选修其他', parentId:'general', requiredCredits:8, countsTowardTotal:false },
  ]
  return { rootCategoryId:'root', categories, courses:[], rules:[], structured:{ categories, courses:[], rules:[], coursePools:[], creditTransfers:[], issues:[] } }
}
function record(overrides={}) {
  return { id:'row', code:'GEN-1', name:'普通通识课', credits:2, academicYear:'2023-2024', term:'1', grade:'85', gradePoint:3.5, sourceCategory:'通识选修课', courseGroup:'文学、历史、哲学', courseNature:'公选', examType:'正考', invalid:false, rawFields:{姓名:'测试姓名',学号:'TEST-ID',教学班:'CLASS',学分绩点:'7'}, ...overrides }
}

test('按学号前两位识别入学年份，姓名学号从成绩单读取', () => {
  assert.equal(enrollmentYearFromStudentNumber('2212190205'),2022)
  assert.equal(enrollmentYearFromStudentNumber('2612190205'),2026)
  assert.equal(enrollmentYearFromStudentNumber(' 0012190205 '),2000)
  for(const value of ['',null,'TEST-ID','2','22ABC'])assert.equal(enrollmentYearFromStudentNumber(value),null)
  const rows=createTranscriptAttempts([record({rawFields:{姓名:'测试姓名',学号:'2612190205'}})],[],'')
  assert.deepEqual(inferStudentIdentity(rows),{name:'测试姓名',studentNumber:'2612190205',enrollmentYear:2026})
})

test('旧档案的年级及建议修读学年按学号修正，保留原文相对学期', () => {
  const p=fixture(), core={id:'course',code:'GEN-1',name:'普通通识课',credits:2,categoryId:'literature',suggestedSemester:'2023-2024 第1学期'}
  p.courses=[core];p.structured.courses=[{...core,suggestedSemester:'一1'}]
  const rows=createTranscriptAttempts([record({rawFields:{姓名:'测试姓名',学号:'2212190205'}})],p.courses,'')
  const student={name:'我的学业档案',studentNumber:'本机档案',institution:'-',enrollmentYear:2023}
  enrichImportedData(p,rows,student)
  assert.equal(student.enrollmentYear,2022);assert.equal(student.name,'测试姓名')
  assert.equal(p.courses[0].suggestedSemester,'2022-2023 第1学期');assert.equal(rows[0].suggestedAcademicYear,'2022-2023')
  assert.equal(p.structured.courses[0].suggestedSemester,'一1')
})
test('开放选修根据明确课程归属进入子模块，原始字段保留，学分只计一次', () => {
  const plan=fixture(), student={name:'我的学业档案',studentNumber:'本机档案',institution:'未提供'}
  const rows=createTranscriptAttempts([record()], [], 'grade.txt')
  enrichImportedData(plan,rows,student); enrichImportedData(plan,rows,student)
  assert.equal(rows[0].categoryId,'literature'); assert.equal(rows[0].transcriptMatch,'category')
  assert.deepEqual(rows[0].requirementGroupPath,['主修培养要求','通识选修课','“文学∙历史∙哲学”模块'])
  assert.equal(rows[0].weightedGradePoint,7); assert.equal(rows[0].teachingClass,'CLASS')
  assert.equal(student.name,'测试姓名'); assert.equal(student.studentNumber,'TEST-ID')
  assert.equal(plan.courses.length,1); assert.equal(evaluateStructuredPlan(plan,rows).graduationCredits,2)
  assert.ok(assignableCategories(plan).some(category=>category.id==='history'))
  assert.ok(!assignableCategories(plan).some(category=>category.id==='root'))
})
test('艺术类只计通识总量，不擅自认定公共艺术；必修异码保留待认定', () => {
  const plan=fixture(), rows=createTranscriptAttempts([record({courseGroup:'艺术、宗教、文化'}),record({id:'old',code:'OLD',name:'旧版必修',sourceCategory:'普通共同课',courseGroup:'',courseNature:'必修'})],[],'grade.txt')
  enrichImportedData(plan,rows)
  assert.equal(rows[0].categoryId,'general'); assert.match(rows[0].classificationReview,/不自动认定/)
  assert.equal(rows[1].recognizedCourseId,null); assert.equal(rows[1].recognitionStatus,'pending')
  rows[0].transcriptMatch='manual'; rows[0].recognizedCourseId=null; rows[0].categoryId=''; rows[0].recognitionStatus='pending'
  enrichImportedData(plan,rows); assert.equal(rows[0].recognizedCourseId,null)
})
test('手工认定在重新导入时保留，新成绩继续取最高值', () => {
  const plan=fixture(), rows=createTranscriptAttempts([record()],[],'a.txt')
  enrichImportedData(plan,rows); rows[0].transcriptMatch='manual'
  plan.courses[0].categoryId='history'; rows[0].categoryId='history'
  const incoming=createTranscriptAttempts([record({grade:'90'})],[],'b.txt')
  inheritManualMappings(rows,incoming,plan); enrichImportedData(plan,incoming)
  assert.equal(incoming[0].categoryId,'history');assert.equal(incoming[0].transcriptMatch,'manual');assert.equal(incoming[0].recognizedCredits,2)
})
test('补考、重修最高成绩单独派生，物理记录不改写为汇总行', () => {
  const rows=createTranscriptAttempts([record({id:'1',grade:'50'}),record({id:'2',grade:'65',examType:'补考'}),record({id:'3',grade:'92',examType:'重修'})],[],'grade.txt')
  const summary=summarizeCourseHistory(rows)
  assert.equal(summary.recordCount,3); assert.equal(summary.maximumGrade,92);assert.equal(summary.makeupGrade,65);assert.equal(summary.retakeGrade,92)
  assert.equal(rows[0].maximumGrade,50);assert.equal(rows[0].makeupGrade,null)
})
test('通识总学分满足时，缺少五史等子规则仍向分类卡片传播未满足', () => {
  const plan=fixture(), selector=id=>({kind:'set',categoryIds:[id],courseIds:[],poolIds:[]})
  plan.structured.rules=[{id:'r',name:'通识要求',scope:'major',modality:'required',expression:{op:'AND',label:'通识细则',children:[{op:'CREDITS',label:'通识总量',min:12,selector:selector('general')},{op:'CREDITS',label:'五史',min:1,selector:selector('history')}]}}]
  plan.rules=[{id:'r',categoryId:'general',expression:plan.structured.rules[0].expression}]
  const rows=createTranscriptAttempts([record({credits:12})],[],'grade.txt');enrichImportedData(plan,rows)
  const states=structuredCategoryStates(plan,evaluateStructuredPlan(plan,rows))
  assert.equal(evaluateStructuredPlan(plan,rows).categoryCredits.get('general'),12)
  assert.equal(states.get('general').status,'unmet');assert.match(states.get('general').reason,/五史/)
})
