import test from 'node:test'
import assert from 'node:assert/strict'
import { createTranscriptAttempts, matchTranscriptCourse, summarizeTranscript } from '../../src/services/transcript.ts'
import { confirmCourseNameMatch, enrichImportedData, inheritManualMappings } from '../../src/services/imports/classification.ts'

const course=(id='new',code='NEW',name='数据结构')=>({id,code,name,credits:3,creditsKnown:true,categoryId:'cat',suggestedSemester:'2023-2024 第1学期',courseType:'required'})
const record=(overrides={})=>({id:'r1',code:'OLD',name:'数据结构',credits:4,academicYear:'2022-2023',term:'1',grade:'86',gradePoint:3.6,sourceCategory:'学科共同课',courseNature:'必修',examType:'正考',invalid:false,...overrides})
const plan=(courses=[course()])=>({rootCategoryId:'root',categories:[{id:'root',name:'主修',parentId:null},{id:'cat',name:'学科共同课',parentId:'root',countsTowardTotal:true}],courses,rules:[]})

test('唯一同名异码自动对应，学分不同时保留两边数值与黄色标记',()=>{
  const rows=createTranscriptAttempts([record()], [course()], 'grades.txt')
  assert.equal(rows[0].recognizedCourseId,'new');assert.equal(rows[0].recognitionStatus,'recognized')
  assert.equal(rows[0].codeMismatchPending,true);assert.equal(rows[0].originalCredits,4);assert.equal(rows[0].recognizedCredits,4)
  assert.match(rows[0].reason,/OLD → NEW/);assert.match(rows[0].reason,/3 学分/)
})

test('唯一同课号同学分允许名称差异，保留双方名称并可确认、继承确认',()=>{
  const p=plan([course('health','HEALTH','大学生心理健康教育')])
  const input=record({code:'HEALTH',name:'大学生心理健康',credits:3})
  const rows=createTranscriptAttempts([input,record({...input,id:'r2',grade:'94'})],p.courses,'')
  assert.ok(rows.every(row=>row.recognizedCourseId==='health'&&row.nameMismatchPending&&!row.codeMismatchPending))
  assert.equal(rows[0].courseName,'大学生心理健康')
  assert.equal(p.courses[0].name,'大学生心理健康教育')
  assert.equal(summarizeTranscript(rows).earnedCredits,3)
  confirmCourseNameMatch(p,rows,'HEALTH','health')
  assert.ok(rows.every(row=>!row.nameMismatchPending&&row.transcriptMatch==='manual'))
  const incoming=createTranscriptAttempts([input],p.courses,'again.txt')
  inheritManualMappings(rows,incoming,p);enrichImportedData(p,incoming)
  assert.equal(incoming[0].nameMismatchPending,false)
})

test('同课号名称不同但学分冲突、未知或课号不唯一时仍需核对',()=>{
  const input=record({code:'HEALTH',name:'大学生心理健康',credits:3})
  const target=course('health','HEALTH','大学生心理健康教育')
  for(const catalog of [[{...target,credits:2}],[{...target,credits:null,creditsKnown:false}],[target,{...target,id:'other'}]]){
    const row=createTranscriptAttempts([input],catalog,'')[0]
    assert.equal(row.transcriptMatch,'review');assert.equal(row.recognizedCourseId,null)
    assert.equal(row.nameMismatchPending,false)
  }
})

test('已有档案的名称差异待核对记录升级为自动对应，人工选择保持不变',()=>{
  const p=plan([course('health','HEALTH','大学生心理健康教育')])
  const rows=createTranscriptAttempts([record({code:'HEALTH',name:'大学生心理健康',credits:3})],p.courses,'')
  Object.assign(rows[0],{recognizedCourseId:null,recognizedCredits:0,recognitionStatus:'pending',transcriptMatch:'review',nameMismatchPending:false})
  enrichImportedData(p,rows)
  assert.equal(rows[0].recognizedCourseId,'health');assert.equal(rows[0].nameMismatchPending,true)
  Object.assign(rows[0],{recognizedCourseId:null,transcriptMatch:'manual',nameMismatchPending:false})
  enrichImportedData(p,rows);assert.equal(rows[0].recognizedCourseId,null)
})
test('全半角括号、空格、罗马数字可统一，课程名称的实验和英文字样不删减',()=>{
  assert.equal(matchTranscriptCourse(record({name:' 高等数学Ⅱ（上） '}),[course('math','M','高等数学II(上)')]).status,'name_match')
  assert.equal(matchTranscriptCourse(record({name:'操作系统实验'}),[course('os','O','操作系统')]).status,'outside_plan')
  assert.equal(matchTranscriptCourse(record({name:'操作系统(英)'}),[course('os','O','操作系统')]).status,'outside_plan')
})
test('多个同名候选不任选第一个，必须选择；相同课号优先',()=>{
  const catalog=[course('a','NEW-A'),course('b','NEW-B')]
  const row=createTranscriptAttempts([record()],catalog,'')[0]
  assert.equal(row.recognizedCourseId,null);assert.equal(row.codeMismatchPending,true);assert.equal(row.candidateCourseIds.length,2)
  const same=createTranscriptAttempts([record({code:'NEW-B',credits:3})],catalog,'')[0]
  assert.equal(same.recognizedCourseId,'b');assert.equal(same.codeMismatchPending,false)
})
test('确认作用于该原课号的全部考试，持久化及重导不重新出现黄色标记',()=>{
  const p=plan(), rows=createTranscriptAttempts([record(),record({id:'r2',grade:'92',examType:'重修'})],p.courses,'')
  confirmCourseNameMatch(p,rows,'OLD','new')
  assert.ok(rows.every(row=>!row.codeMismatchPending&&row.transcriptMatch==='manual'))
  const saved=JSON.parse(JSON.stringify({p,rows}))
  enrichImportedData(saved.p,saved.rows)
  assert.ok(saved.rows.every(row=>!row.codeMismatchPending))
  const incoming=createTranscriptAttempts([record({grade:'94'})],p.courses,'again.txt')
  inheritManualMappings(saved.rows,incoming,p);enrichImportedData(p,incoming)
  assert.equal(incoming[0].codeMismatchPending,false);assert.equal(incoming[0].maximumGrade,94)
  assert.equal(rows[0].courseCode,'OLD');assert.equal(rows[0].maximumGrade,86)
})
test('旧档案自动升级同名对应，已有人工分类保留；作废成绩不参与对应',()=>{
  const p=plan(), rows=createTranscriptAttempts([record()],[],'')
  enrichImportedData(p,rows);assert.equal(rows[0].recognizedCourseId,'new');assert.equal(rows[0].codeMismatchPending,true)
  rows[0].transcriptMatch='manual';rows[0].recognizedCourseId=null;rows[0].codeMismatchPending=false
  enrichImportedData(p,rows);assert.equal(rows[0].recognizedCourseId,null)
  const invalid=createTranscriptAttempts([record({invalid:true})],p.courses,'')
  enrichImportedData(p,invalid);assert.equal(invalid[0].recognitionStatus,'excluded');assert.equal(invalid[0].codeMismatchPending,false)
})
test('多个原课号对应同一方案课程时只取最高成绩，确认不会改写历史成绩',()=>{
  const p=plan(), rows=createTranscriptAttempts([record(),record({id:'r2',code:'OLD-2',grade:'90',gradePoint:4,credits:3}),record({id:'r3',code:'NEW',grade:'70',gradePoint:2,credits:3})],p.courses,'')
  const summary=summarizeTranscript(rows)
  assert.equal(summary.courseCount,1);assert.equal(summary.earnedCredits,3);assert.equal(summary.gpa,4)
  confirmCourseNameMatch(p,rows,'OLD','new')
  assert.equal(rows[0].maximumGrade,86);assert.equal(rows[1].codeMismatchPending,true)
  assert.throws(()=>confirmCourseNameMatch(plan([course('other','O','操作系统')]),rows,'OLD','other'),/名称相同/)
})
