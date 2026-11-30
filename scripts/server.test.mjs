import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, symlink, mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createAppServer } from './server.mjs'

test('线上入口保护网页和付费接口，支持路由刷新且不暴露服务端文件', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'uaqs-server-'))
  await writeFile(path.join(directory, 'index.html'), '<main>academic</main>')
  let calls = 0
  let finish
  const server = createAppServer({ directory, username: 'team', password: 'example-password-for-tests',
    importer: async (bytes, filename) => {
      calls++
      assert.equal(filename, 'plan.docx')
      assert.equal(bytes.toString(), 'test-file')
      await new Promise(resolve => { finish = resolve })
      return { validation: { valid: true } }
    },
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    finish?.()
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const auth = { Authorization: 'Basic ' + Buffer.from('team:example-password-for-tests').toString('base64') }
  assert.equal((await fetch(base + '/api/health')).status, 200)
  assert.equal((await fetch(base + '/')).status, 401)
  assert.equal((await fetch(base + '/api/curriculum/import', { method: 'POST' })).status, 401)
  assert.equal(calls, 0)
  const page = await fetch(base + '/personal', { headers: auth })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /academic/)
  for (const name of ['/llm.config.local.json', '/.env', '/.local/run.json', '/missing.js', '/api/missing']) {
    assert.equal((await fetch(base + name, { headers: auth })).status, 404, name)
  }
  const upload = { method: 'POST', headers: { ...auth, 'X-File-Name': 'plan.docx' }, body: 'test-file' }
  assert.equal((await fetch(base + '/api/curriculum/import', { ...upload, headers: { ...upload.headers, Origin: 'https://other.example' } })).status, 403)
  const first = fetch(base + '/api/curriculum/import', upload)
  // 只等本地假解析器进入，不访问任何模型。
  while (!finish) await new Promise(resolve => setImmediate(resolve))
  assert.equal((await fetch(base + '/api/curriculum/import', upload)).status, 409)
  finish()
  assert.equal((await first).status, 200)
  assert.equal(calls, 1)
})

test('未配置访问密码时拒绝启动公网服务', () => {
  assert.throws(() => createAppServer({ password: '' }), /UAQS_ACCESS_PASSWORD/)
})

test('通过部署目录链接启动时，正式服务确实监听而非直接退出', { timeout: 15000 }, async t => {
  const runtimeDirectory = fileURLToPath(new URL('../.local/', import.meta.url))
  await mkdir(runtimeDirectory, { recursive: true })
  const directory = await mkdtemp(path.join(runtimeDirectory, 'server-entry-'))
  const alias = path.join(directory, 'current')
  await symlink(fileURLToPath(new URL('../', import.meta.url)), alias, process.platform === 'win32' ? 'junction' : 'dir')
  const child = spawn(process.execPath, [path.join(alias, 'scripts/server.mjs')], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', UAQS_ACCESS_PASSWORD: 'temporary-entrypoint-test-password' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise(resolve => child.once('close', resolve))
      child.kill()
      await closed
    }
    await rm(directory, { recursive: true, force: true })
  })
  await new Promise((resolve, reject) => {
    let output = ''
    child.on('error', reject)
    child.once('exit', code => reject(new Error('Server exited before listening: ' + code + '\n' + output)))
    child.stdout.on('data', chunk => {
      output += chunk.toString()
      if (output.includes('Academic service listening on port')) resolve()
    })
    child.stderr.on('data', chunk => { output += chunk.toString() })
  })
})
