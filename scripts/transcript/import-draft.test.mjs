import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createPinia, disposePinia } from 'pinia'
import { IMPORT_REVISION } from '../../src/services/imports/classification.ts'

let server, drafts
const session = new Map(), profiles = new Map(), instances = []
globalThis.sessionStorage = { getItem: key => session.get(key) ?? null, setItem: (key, value) => session.set(key, value), removeItem: key => session.delete(key) }
globalThis.localStorage = { getItem: key => profiles.get(key) ?? null, setItem: (key, value) => profiles.set(key, value) }
before(async () => {
  server = await createServer({ configFile: false, resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } }, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' })
  drafts = await server.ssrLoadModule('/src/stores/importDraft.ts')
})
after(async () => { instances.forEach(disposePinia); await server?.close() })
const instance = () => { const pinia = createPinia(); instances.push(pinia); return drafts.useImportDraftStore(pinia) }
const response = () => ({ result: { schemaVersion: 3, plans: [{ name: '测试方案' }] }, validation: { valid: true, warnings: [] }, warnings: [] })
const parsed = () => [{ id: 'r1', code: 'A', name: '课程A', credits: 2, grade: '91', academicYear: '2026-2027', term: '1' }]
const state = () => ({ schemaVersion: 3, importRevision: 7, student: { id: 'unsaved-student', name: '核对中的档案' }, plans: [{ id: 'draft-plan', courses: [], categories: [] }], attempts: [] })

test('未保存结果、文件信息、方案选择、确认关系及筛选可恢复；原始文件字节不写入暂存', async () => {
  session.clear(); profiles.clear()
  const store = instance()
  await store.setFile(new File(['sensitive original bytes'], 'plan.docx'), 'plan')
  await store.setFile(new File(['grades'], 'grades.txt'), 'grades')
  store.extraction = response(); store.parsedRecords = parsed(); store.planIndex = 0; store.draft = state(); store.name = '待保存'
  store.branchChoices.set(0, { r: 1 }); store.confirmedNames.set(0, { OLD: 'NEW' }); store.showAll = true
  store.persist()
  const serialized = session.get(drafts.IMPORT_DRAFT_KEY)
  assert.equal(serialized.includes('sensitive original bytes'), false)
  const restored = instance()
  assert.equal(drafts.isImportFile(restored.planFile), false)
  assert.equal(restored.planFile.name, 'plan.docx'); assert.equal(restored.gradeFile.name, 'grades.txt')
  assert.deepEqual(restored.draft, { ...state(), importRevision: IMPORT_REVISION }); assert.deepEqual(restored.parsedRecords, parsed())
  assert.equal(restored.planIndex, 0); assert.equal(restored.branchChoices.get(0).r, 1); assert.equal(restored.confirmedNames.get(0).OLD, 'NEW')
  assert.equal(restored.parsing, false); assert.equal(restored.showAll, true)
})

test('同内容方案重新选择复用解析；同名同大小同时间但内容改变必须失效', async () => {
  session.clear(); profiles.clear()
  const store = instance(), info = { lastModified: 123 }
  await store.setFile(new File(['aaaa'], 'plan.docx', info), 'plan')
  store.extraction = response(); store.draft = state(); store.branchChoices.set(0, { r: 1 })
  await store.setFile(new File(['aaaa'], 'plan.docx', info), 'plan')
  assert.ok(store.extraction); assert.ok(store.draft)
  await store.setFile(new File(['bbbb'], 'plan.docx', info), 'plan')
  assert.equal(store.extraction, null); assert.equal(store.draft, null); assert.equal(store.branchChoices.size, 0)
})

test('仅更换成绩单不丢失培养方案解析；清空删除暂存，不影响正式档案', async () => {
  session.clear(); profiles.clear()
  profiles.set('uaqs.academic.profiles.v1', JSON.stringify({ profiles: [{ student: { id: 'saved' } }] }))
  const original = profiles.get('uaqs.academic.profiles.v1'), store = instance()
  await store.setFile(new File(['plan'], 'plan.docx'), 'plan')
  store.extraction = response(); store.parsedRecords = parsed(); store.draft = state()
  store.confirmedNames.set(0, { OLD: 'NEW' })
  await store.setFile(new File(['new grades'], 'other.txt'), 'grades')
  assert.ok(store.extraction); assert.equal(store.parsedRecords.length, 0); assert.equal(store.draft, null)
  assert.equal(store.confirmedNames.size, 0)
  store.reset()
  assert.equal(session.has(drafts.IMPORT_DRAFT_KEY), false)
  assert.equal(profiles.get('uaqs.academic.profiles.v1'), original)
})

test('坏缓存和已正式保存的草稿不会恢复为未确认档案', () => {
  session.clear(); profiles.clear()
  session.set(drafts.IMPORT_DRAFT_KEY, '{bad JSON')
  assert.equal(instance().draft, null)
  const store = instance(); store.name = 'draft'; store.draft = state(); store.persist()
  const valid = session.get(drafts.IMPORT_DRAFT_KEY), bad = JSON.parse(valid)
  bad.branchChoices = [123]
  session.set(drafts.IMPORT_DRAFT_KEY, JSON.stringify(bad))
  assert.equal(instance().draft, null)
  session.set(drafts.IMPORT_DRAFT_KEY, valid)
  profiles.set('uaqs.academic.profiles.v1', JSON.stringify({ profiles: [{ student: { id: 'unsaved-student' } }] }))
  assert.equal(instance().draft, null)
  assert.equal(session.has(drafts.IMPORT_DRAFT_KEY), false)
})
