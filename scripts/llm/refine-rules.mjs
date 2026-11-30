import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import Ajv from 'ajv'
import { loadConfig, requestBody, callModel } from './client.mjs'
import { validateResult } from './validate.mjs'
import { normalizeRules } from './normalize.mjs'

// 用已有课程目录调试规则提示词。正式提取仍由 check.mjs 一次调用完成。
const root = fileURLToPath(new URL('../../', import.meta.url))
const { values } = parseArgs({ options: {
  run: { type: 'string' }, config: { type: 'string', default: path.join(root, 'llm.config.local.json') },
  output: { type: 'string' },
} })

async function main() {
  if (!values.run) throw new Error('用法：npm run llm:refine -- --run 某次结果目录')
  const read = async (name) => JSON.parse(await readFile(path.join(values.run, name), 'utf8'))
  const baseline = await read('result.json')
  const document = await read('document.json')
  const schema = JSON.parse(await readFile(new URL('./schema.json', import.meta.url), 'utf8'))
  const prompt = await readFile(new URL('./prompt.txt', import.meta.url), 'utf8')
  const properties = Object.fromEntries(['rules', 'coursePools', 'creditTransfers', 'issues'].map((key) => [key, schema.definitions.plan.properties[key]]))
  const refinementSchema = {
    $schema: schema.$schema, type: 'object', additionalProperties: false, required: ['plans'],
    properties: { plans: { type: 'array', minItems: baseline.plans.length, maxItems: baseline.plans.length, items: {
      type: 'object', additionalProperties: false, required: ['planIndex', ...Object.keys(properties)],
      properties: { planIndex: { type: 'integer', minimum: 0, maximum: baseline.plans.length - 1 }, ...properties },
    } } }, definitions: schema.definitions,
  }
  const validate = new Ajv({ allErrors: true, strict: true }).compile(refinementSchema)
  const plans = baseline.plans.map((plan, planIndex) => ({
    planIndex, name: plan.name, trainingType: plan.trainingType,
    categories: plan.categories.map(({ childOperator: _old, ...category }) => category),
    courses: plan.courses.map(({ id, code, name, credits, categoryId, notes, sourceIds }) => ({ id, code, name, credits, categoryId, notes, sourceIds })),
    previousRules: plan.rules, previousIssues: plan.issues,
  }))
  const messages = [
    { role: 'system', content: prompt + '\n本轮为规则提示词调试，仅按本轮 Schema 返回 plans（不含 schemaVersion）。每项返回 planIndex、rules、coursePools、creditTransfers、issues。课程与分类目录已给定且不得修改。重新阅读原文修正旧规则，旧规则只是待核对草稿。返回全部规则及问题，不是增量补丁。' },
    { role: 'user', content: JSON.stringify({ schema: refinementSchema, document, plans }) },
  ]
  const config = await loadConfig(values.config)
  const body = requestBody(config, messages, refinementSchema)
  const directory = path.resolve(values.output ?? path.join(root, '.local/llm-check', new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8)))
  await mkdir(path.dirname(directory), { recursive: true })
  await mkdir(directory)
  const save = (name, data) => writeFile(path.join(directory, name), JSON.stringify(data, null, 2) + '\n', 'utf8')
  await save('document.json', document)
  await save('messages.json', messages)
  await save('request.json', body)
  await save('run.json', { mode: 'rules-refinement', baseline: path.resolve(values.run), model: config.model, state: 'running' })
  console.log('规则试跑目录 ' + directory)
  try {
    const response = await callModel(config, body)
    await save('response.json', response)
    const raw = response.choices?.[0]?.message?.content
    if (typeof raw === 'string') await writeFile(path.join(directory, 'response.txt'), raw, 'utf8')
    if (response.choices?.[0]?.finish_reason !== 'stop' || !raw?.trim()) throw new Error('模型输出未正常完成')
    const refinement = JSON.parse(raw)
    if (!validate(refinement)) {
      await save('validation.json', { valid: false, errors: validate.errors, warnings: [], plans: [] })
      throw new Error('模型规则字段不符合定义，请查看 validation.json')
    }
    if (new Set(refinement.plans.map((plan) => plan.planIndex)).size !== baseline.plans.length) throw new Error('返回方案索引重复或缺失')
    const merged = { schemaVersion: 3, plans: baseline.plans.map((plan, index) => {
      const { planIndex: _index, ...updated } = refinement.plans.find((row) => row.planIndex === index)
      return { ...plan, ...updated, categories: plan.categories.map(({ childOperator: _old, ...category }) => category) }
    }) }
    const { result, changes } = normalizeRules(merged)
    if (changes.length) await save('normalization.json', changes)
    await save('result.json', result)
    const report = validateResult(result, schema, document)
    await save('validation.json', report)
    const references = new Set(result.plans.flatMap((plan) => [...plan.categories, ...plan.courses, ...plan.rules, ...plan.issues, ...plan.coursePools, ...plan.creditTransfers].flatMap((row) => row.sourceIds)))
    await save('sources.json', document.blocks.filter((block) => references.has(block.locator)))
    await save('run.json', { mode: 'rules-refinement', baseline: path.resolve(values.run), model: config.model, state: report.valid ? 'validated' : 'invalid', usage: response.usage })
    console.log(JSON.stringify(report, null, 2))
    if (!report.valid) process.exitCode = 1
  } catch (error) {
    await save('run.json', { mode: 'rules-refinement', baseline: path.resolve(values.run), model: config.model, state: 'failed', error: error.message })
    throw error
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })
