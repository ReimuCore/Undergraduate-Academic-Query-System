import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

let server, parsePlanFile
before(async () => {
  server = await createServer({ configFile: false, resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } }, server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'silent' })
  ;({ parsePlanFile } = await server.ssrLoadModule('/src/services/imports/parseFiles.ts'))
})
after(async () => { await server?.close() })
const file = () => new File(['test plan'], 'plan.docx')
const result = () => ({ result: { schemaVersion: 3, plans: [{ name: '测试方案' }] }, validation: { valid: true, warnings: [] }, warnings: [] })
function withoutTimeout(t) {
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined })
  t.after(() => Object.defineProperty(AbortSignal, 'timeout', descriptor))
}

test('没有 AbortSignal.timeout 的浏览器仍能发送培养方案并读取解析结果', async t => {
  withoutTimeout(t)
  let signal
  const expected = result()
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/curriculum/import')
    assert.equal(options.method, 'POST')
    assert.equal(options.body.name, 'plan.docx')
    signal = options.signal
    return Response.json(expected)
  })
  assert.deepEqual(await parsePlanFile(file()), expected)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(signal.aborted, false)
})

test('解析请求超时会取消请求并返回可读错误', async t => {
  withoutTimeout(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  t.mock.method(globalThis, 'fetch', (_url, options) => new Promise((_resolve, reject) => {
    signal = options.signal
    signal.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')), { once: true })
  }))
  const pending = parsePlanFile(file())
  const rejected = assert.rejects(pending, /请求失败或超时/)
  t.mock.timers.tick(360000)
  await rejected
  assert.equal(signal.aborted, true)
})

test('成功、登录失效和坏响应都清除计时器', async t => {
  withoutTimeout(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const signals = []
  const responses = [Response.json(result()), new Response('{}', { status: 401 }), new Response('not JSON')]
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    signals.push(options.signal)
    return responses.shift()
  })
  await parsePlanFile(file())
  await assert.rejects(parsePlanFile(file()), /登录已失效/)
  await assert.rejects(parsePlanFile(file()), /返回异常/)
  t.mock.timers.tick(360000)
  assert.ok(signals.every(signal => !signal.aborted))
})

test('收到响应头后读取正文超时也会取消请求', async t => {
  withoutTimeout(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => ({
    status: 200, ok: true,
    json: () => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')), { once: true })),
  }))
  const pending = parsePlanFile(file())
  const rejected = assert.rejects(pending, /请求失败或超时/)
  await Promise.resolve()
  t.mock.timers.tick(360000)
  await rejected
})
