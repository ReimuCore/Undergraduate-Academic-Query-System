import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import Ajv from 'ajv'
import { extractDocument } from './extract.mjs'
import { loadConfig, requestBody, callModel } from './client.mjs'
import { normalizeRules } from './normalize.mjs'
import { validateResult } from './validate.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

export async function importCurriculum(bytes, filename) {
  const extension = path.extname(filename).toLowerCase()
  if (!['.pdf', '.docx'].includes(extension)) throw new Error('请选择 .docx 或 .pdf 培养方案')
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('培养方案须为非空文件，且不能超过 10 MB')
  const config = await loadConfig(path.join(root, 'llm.config.local.json'))
  const schema = JSON.parse(await readFile(new URL('./schema.json', import.meta.url), 'utf8'))
  new Ajv({ strict: true }).compile(schema)
  const importId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8)
  const directory = path.join(process.env.UAQS_IMPORT_DIRECTORY || path.join(root, '.local/llm-import'), importId)
  await mkdir(directory, { recursive: true })
  const save = (name, data) => writeFile(path.join(directory, name), JSON.stringify(data, null, 2) + '\n')
  const input = path.join(directory, 'input' + extension)
  await writeFile(input, bytes)
  try {
    const document = await extractDocument(input)
    document.filename = filename
    const prompt = await readFile(new URL('./prompt.txt', import.meta.url), 'utf8')
    const messages = [{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify({ schema, document }) }]
    const body = requestBody(config, messages, schema)
    await save('document.json', document)
    await save('request.json', body) // 密钥只存在请求头，不写入存档或返回前端。
    await save('run.json', { importId, filename, model: config.model, state: 'running' })
    const response = await callModel(config, body)
    await save('response.json', response)
    const choice = response.choices?.[0], raw = choice?.message?.content
    if (typeof raw === 'string') await writeFile(path.join(directory, 'response.txt'), raw)
    if (choice?.finish_reason !== 'stop' || !raw?.trim()) throw new Error('模型输出未完整结束，请检查输出额度后重试')
    let parsed
    try { parsed = JSON.parse(raw) } catch { throw new Error('模型返回的 JSON 无法读取，请调整提示词后重试') }
    const { result, changes } = normalizeRules(parsed)
    const validation = validateResult(result, schema, document)
    await save('result.json', result)
    await save('validation.json', validation)
    if (changes.length) await save('normalization.json', changes)
    if (!validation.valid) throw new Error('模型结果未通过结构或引用校验，本次未导入。' + validation.errors.slice(0, 2).join('；'))
    await save('run.json', { importId, filename, model: config.model, state: 'validated', usage: response.usage })
    return { importId, filename, result, validation, warnings: document.warnings }
  } catch (error) {
    await save('run.json', { importId, filename, state: 'failed', error: error.message })
    throw error
  }
}

export function createCurriculumImportMiddleware(importer = importCurriculum) {
  let busy = false
  return async (request, response, next) => {
    if (new URL(request.url ?? '/', 'http://localhost').pathname !== '/api/curriculum/import') return next()
    const send = (status, data) => { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(data)) }
    if (request.method !== 'POST') return send(405, { error: '请通过文件上传调用解析接口' })
    try { if (request.headers.origin && new URL(request.headers.origin).host !== request.headers.host) return send(403, { error: '不接受跨站上传' }) }
    catch { return send(403, { error: '上传来源无效' }) }
    if (busy) return send(409, { error: '已有培养方案正在解析，请等待完成后再上传' })
    busy = true
    try {
      const filename = path.basename(decodeURIComponent(String(request.headers['x-file-name'] ?? '')))
      if (!/\.(docx|pdf)$/i.test(filename)) throw new Error('请选择 .docx 或 .pdf 培养方案')
      const chunks = []; let length = 0
      for await (const chunk of request) {
        length += chunk.length
        if (length > 10 * 1024 * 1024) throw new Error('培养方案不能超过 10 MB')
        chunks.push(chunk)
      }
      send(200, await importer(Buffer.concat(chunks), filename))
    } catch (error) { send(422, { error: error.message }) }
    finally { busy = false }
  }
}

export function curriculumImportPlugin(importer = importCurriculum) {
  const middleware = createCurriculumImportMiddleware(importer)
  const install = (server) => { server.middlewares.use(middleware) }
  return { name: 'curriculum-import-api', configureServer: install, configurePreviewServer: install }
}
