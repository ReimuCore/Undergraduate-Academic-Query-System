import { readFile } from 'node:fs/promises'

export async function loadConfig(file) {
  let config
  try {
    const text = process.env.UAQS_LLM_CONFIG_JSON || await readFile(process.env.UAQS_LLM_CONFIG_FILE || file, 'utf8')
    config = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('API 配置无法读取，请在 llm.config.local.json 中填写配置')
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('API 配置须为 JSON 对象')
  if (typeof config.baseUrl !== 'string' || !config.baseUrl.trim() || typeof config.model !== 'string' || !config.model.trim()) {
    throw new Error('请在 llm.config.local.json 填写 baseUrl 和 model')
  }
  const endpoint = new URL(config.baseUrl.trim())
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('baseUrl 须为不含密码、查询参数或片段的 HTTP(S) API 地址')
  }
  const apiKey = process.env[config.apiKeyEnv || 'UAQS_LLM_API_KEY'] || config.apiKey || ''
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
  if (!local && endpoint.protocol !== 'https:') throw new Error('远程 API 地址请使用 HTTPS')
  if (!local && !apiKey) throw new Error('请在本地配置的 apiKey 或指定环境变量中填写密钥')
  if (!['none', 'json_object', 'json_schema'].includes(config.responseFormat)) throw new Error('responseFormat 应为 none、json_object 或 json_schema')
  if (config.reasoningEffort != null && !['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(config.reasoningEffort)) {
    throw new Error('reasoningEffort 应为 none、low、medium、high、xhigh、max 或 null')
  }
  for (const name of ['maxTokens', 'timeoutMs']) {
    if (!Number.isInteger(config[name]) || config[name] < 1) throw new Error(name + ' 须为正整数')
  }
  if (config.temperature != null && (!Number.isFinite(config.temperature) || config.temperature < 0)) throw new Error('temperature 须为非负数或 null')
  const apiPath = endpoint.pathname.replace(/\/+$/, '')
  endpoint.pathname = apiPath.endsWith('/chat/completions') ? apiPath : apiPath + '/chat/completions'
  return { ...config, endpoint: endpoint.href, apiKey }
}

export function requestBody(config, messages, schema) {
  const body = {
    model: config.model, messages, stream: false, max_tokens: config.maxTokens,
  }
  if (config.temperature != null) body.temperature = config.temperature
  if (config.reasoningEffort != null) body.reasoning_effort = config.reasoningEffort
  if (config.responseFormat === 'json_object') body.response_format = { type: 'json_object' }
  if (config.responseFormat === 'json_schema') {
    const { $schema: _dialect, ...definition } = schema
    body.response_format = { type: 'json_schema', json_schema: { name: 'curriculum_extraction', strict: true, schema: definition } }
  }
  return body
}

export async function callModel(config, body) {
  const headers = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers.Authorization = 'Bearer ' + config.apiKey
  let response
  try {
    response = await fetch(config.endpoint, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(config.timeoutMs),
    })
  } catch (error) {
    if (['TimeoutError', 'AbortError'].includes(error.name)) throw new Error('API 调用超时，可调整 timeoutMs 后重试')
    const code = error.cause?.code
    const detail = {
      ENOTFOUND: 'API 域名无法解析', EAI_AGAIN: 'API 域名解析暂时失败',
      ECONNREFUSED: 'API 连接被拒绝', ECONNRESET: 'API 连接被中断',
      ETIMEDOUT: 'API 连接超时', UND_ERR_CONNECT_TIMEOUT: 'API 连接超时',
      UND_ERR_SOCKET: 'API 网络连接中断',
      CERT_HAS_EXPIRED: 'API 证书已过期', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'API 证书无法验证',
    }[code] ?? 'API 网络连接失败'
    throw new Error(detail + '，尚未收到接口响应。请检查网络或代理，重启本地服务后重试。', { cause: error })
  }
  if (!response.ok) {
    // 服务端错误正文可能回显请求信息，只报告状态。
    await response.body?.cancel()
    throw new Error('API 返回 HTTP ' + response.status + '。请检查密钥、模型名以及 responseFormat、maxTokens 等配置')
  }
  try {
    return await response.json()
  } catch {
    throw new Error('API 返回体不是 JSON，请检查 baseUrl 是否指向模型 API')
  }
}
