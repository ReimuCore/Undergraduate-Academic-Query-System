import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import Ajv from 'ajv'
import { extractDocument } from './extract.mjs'
import { loadConfig, requestBody, callModel } from './client.mjs'
import { validateResult } from './validate.mjs'
import { normalizeRules } from './normalize.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const { values } = parseArgs({
  options: {
    file: { type: 'string' }, config: { type: 'string', default: path.join(root, 'llm.config.local.json') },
    prepare: { type: 'boolean', default: false }, validate: { type: 'string' },
    document: { type: 'string' }, output: { type: 'string' }, help: { type: 'boolean' },
  },
})

function printReport(report) {
  console.log('结构校验 ' + (report.valid ? '通过' : '失败'))
  for (const plan of report.plans) console.log(plan.name + ' / ' + plan.trainingType + '，' + plan.courses + ' 门课程，' + plan.rules + ' 条规则，' + plan.issues + ' 个原文问题')
  for (const error of report.errors) console.log('错误 ' + error)
  for (const warning of report.warnings) console.log('待核对 ' + warning)
}

async function main() {
  if (values.help) {
    console.log('用法\n  npm run llm:check -- --file "培养方案.docx"\n  npm run llm:check -- --file "培养方案.pdf" --prepare\n  npm run llm:check -- --validate "result.json" --document "document.json"\n可选 --config 配置路径，--output 新建结果目录')
    return
  }
  if (Boolean(values.file) === Boolean(values.validate)) throw new Error('请指定 --file 文件或 --validate 结果 JSON')
  if (values.prepare && values.validate) throw new Error('--prepare 适用于文件预提取')
  const schema = JSON.parse(await readFile(new URL('./schema.json', import.meta.url), 'utf8'))
  new Ajv({ strict: true }).compile(schema) // 先检查本地定义，避免在调用 API 后才发现定义错误。
  if (values.validate) {
    const result = JSON.parse(await readFile(values.validate, 'utf8'))
    const document = values.document ? JSON.parse(await readFile(values.document, 'utf8')) : undefined
    const report = validateResult(result, schema, document)
    printReport(report)
    if (!report.valid) process.exitCode = 1
    return
  }
  const config = values.prepare ? null : await loadConfig(values.config)
  const input = path.resolve(values.file)
  const document = await extractDocument(input)
  const prompt = await readFile(new URL('./prompt.txt', import.meta.url), 'utf8')
  const messages = [
    { role: 'system', content: prompt },
    { role: 'user', content: JSON.stringify({ schema, document }) },
  ]
  const runName = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8)
  const directory = path.resolve(values.output ?? path.join(root, '.local', 'llm-check', runName))
  await mkdir(path.dirname(directory), { recursive: true })
  await mkdir(directory) // 已存在的结果目录不会覆盖。
  const save = (name, data) => writeFile(path.join(directory, name), JSON.stringify(data, null, 2) + '\n', 'utf8')
  await save('document.json', document)
  await save('messages.json', messages)
  console.log('输入 ' + input)
  console.log('提取 ' + document.blocks.length + ' 个段落、表格行或 PDF 页面')
  console.log('字符数 ' + messages.reduce((count, message) => count + message.content.length, 0))
  console.log('结果目录 ' + directory)
  for (const warning of document.warnings) console.log('提取提示 ' + warning)
  if (values.prepare) {
    console.log('预提取完成。未调用 API')
    return
  }
  const body = requestBody(config, messages, schema)
  await save('request.json', body) // 请求头和密钥不写入结果。
  await save('run.json', { input, model: config.model, apiHost: new URL(config.endpoint).host, startedAt: new Date().toISOString(), state: 'running' })
  try {
    const response = await callModel(config, body)
    await save('response.json', response)
    const choice = response.choices?.[0]
    const raw = choice?.message?.content
    if (typeof raw === 'string') await writeFile(path.join(directory, 'response.txt'), raw, 'utf8')
    if (choice?.finish_reason !== 'stop') throw new Error('模型返回未正常结束，finish_reason=' + choice?.finish_reason + '。若因 length 截断，请提高 maxTokens 或调整 reasoningEffort 后重试')
    if (typeof raw !== 'string' || !raw.trim()) throw new Error('API 没有返回 message.content，请查看 response.json')
    let parsed
    try { parsed = JSON.parse(raw) } catch { throw new Error('模型返回不是有效 JSON，原始内容已保存到 response.txt') }
    const { result, changes } = normalizeRules(parsed)
    if (changes.length) await save('normalization.json', changes)
    await save('result.json', result)
    const report = validateResult(result, schema, document)
    await save('validation.json', report)
    if (report.valid) {
      const references = new Set(result.plans.flatMap((plan) => [...plan.categories, ...plan.courses, ...plan.rules, ...plan.issues, ...plan.coursePools, ...plan.creditTransfers]
        .flatMap((row) => row.sourceIds)))
      await save('sources.json', document.blocks.filter((block) => references.has(block.locator)))
    }
    await save('run.json', { input, model: config.model, completedAt: new Date().toISOString(), state: report.valid ? 'validated' : 'invalid', usage: response.usage ?? null })
    printReport(report)
    if (!report.valid) process.exitCode = 1
  } catch (error) {
    await save('run.json', { input, model: config.model, completedAt: new Date().toISOString(), state: 'failed', error: error.message })
    throw error
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
