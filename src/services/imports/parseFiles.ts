import type { ImportResponse } from '@/types/structured'

export async function parsePlanFile(file: File): Promise<ImportResponse> {
  if (!/\.(docx|pdf)$/i.test(file.name)) throw new Error('请选择 .docx 或 .pdf 培养方案')
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('培养方案须为非空文件，且不能超过 10 MB')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 360000)
  try {
    let response: Response
    try {
      response = await fetch('/api/curriculum/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file, signal: controller.signal })
    } catch { throw new Error('培养方案解析请求失败或超时，请稍后重试') }
    if (response.status === 401) throw new Error('登录已失效，请刷新页面重新登录')
    if (response.status === 404) throw new Error('培养方案解析服务暂不可用')
    let data: ImportResponse & { error?: string }
    try { data = await response.json() }
    catch { throw new Error(controller.signal.aborted ? '培养方案解析请求失败或超时，请稍后重试' : '解析服务返回异常，请稍后重试') }
    if (!response.ok) throw new Error(data.error ?? '培养方案解析失败')
    if (!data.validation?.valid || data.result?.schemaVersion !== 3 || !data.result.plans.length) throw new Error('培养方案返回结构无效，本次未导入')
    return data
  } finally { clearTimeout(timeout) }
}
export { parseGradeFile } from './gradeParser'
