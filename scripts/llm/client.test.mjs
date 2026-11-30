import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadConfig, callModel } from './client.mjs'

test('托管平台使用服务端 secret，无需读取本地密钥文件', async () => {
  const previous = process.env.UAQS_LLM_CONFIG_JSON
  try {
    process.env.UAQS_LLM_CONFIG_JSON = JSON.stringify({
      baseUrl: 'https://example.com/v1', model: 'test', apiKey: 'server-only-test-key',
      responseFormat: 'json_object', maxTokens: 16, timeoutMs: 1000,
    })
    const config = await loadConfig('nonexistent-config.json')
    assert.equal(config.endpoint, 'https://example.com/v1/chat/completions')
    assert.equal(config.model, 'test')
  } finally {
    if (previous === undefined) delete process.env.UAQS_LLM_CONFIG_JSON
    else process.env.UAQS_LLM_CONFIG_JSON = previous
  }
})

test('API 地址带根路径、版本路径、末尾斜杠或完整端点时均正确拼接', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'uaqs-client-'))
  const file = path.join(directory, 'config.json')
  try {
    for (const [baseUrl, expected] of [
      ['https://example.com', 'https://example.com/chat/completions'],
      ['https://example.com/', 'https://example.com/chat/completions'],
      ['https://example.com/v1/', 'https://example.com/v1/chat/completions'],
      ['https://example.com/v1///', 'https://example.com/v1/chat/completions'],
      ['https://example.com/v1/chat/completions/', 'https://example.com/v1/chat/completions'],
    ]) {
      await writeFile(file, JSON.stringify({ baseUrl, model: 'test', apiKey: 'test', responseFormat: 'none', maxTokens: 16, timeoutMs: 1000 }))
      assert.equal((await loadConfig(file)).endpoint, expected)
    }
  } finally { await unlink(file); await rmdir(directory) }
})

test('网络异常显示具体原因，无法识别的错误不再只显示 0，也不泄露密钥', async t => {
  const networkError = new TypeError('fetch failed', { cause: Object.assign(new Error('sensitive details'), { code: 0 }) })
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw networkError })
  const config = { endpoint: 'https://example.com/chat/completions', timeoutMs: 1000, apiKey: 'private-test-key' }
  await assert.rejects(callModel(config, {}), error => {
    assert.match(error.message, /尚未收到接口响应/)
    assert.doesNotMatch(error.message, /private-test-key|sensitive details|。0/)
    assert.equal(error.cause, networkError)
    return true
  })
  fetch.mock.mockImplementation(async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) })
  await assert.rejects(callModel(config, {}), /域名无法解析/)
  fetch.mock.mockImplementation(async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }) })
  await assert.rejects(callModel(config, {}), /API 调用超时/)
})
