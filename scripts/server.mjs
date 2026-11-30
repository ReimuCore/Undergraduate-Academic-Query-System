import { createServer } from 'node:http'
import { createReadStream, realpathSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createHash, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCurriculumImportMiddleware } from './llm/api.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
}
const digest = value => createHash('sha256').update(value).digest()

export function createAppServer({
  directory = path.join(root, 'dist'),
  username = process.env.UAQS_ACCESS_USER || 'team',
  password = process.env.UAQS_ACCESS_PASSWORD,
  importer,
} = {}) {
  if (!password || password.length < 6) throw new Error('请配置至少 6 位的 UAQS_ACCESS_PASSWORD 访问密码')
  const expected = digest('Basic ' + Buffer.from(username + ':' + password).toString('base64'))
  const importFile = createCurriculumImportMiddleware(importer)
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'same-origin')
    const send = (status, message) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ error: message }))
    }
    try {
      const url = new URL(request.url || '/', 'http://localhost')
      // 平台健康检查不需要浏览器登录，也不调用模型。
      if (url.pathname === '/api/health' && ['GET', 'HEAD'].includes(request.method)) {
        response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        return response.end(request.method === 'HEAD' ? undefined : '{"ok":true}')
      }
      if (!timingSafeEqual(digest(String(request.headers.authorization || '')), expected)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="Academic", charset="UTF-8"')
        return send(401, '请输入测试访问账号和密码')
      }
      if (url.pathname === '/api/curriculum/import') return await importFile(request, response, () => send(404, '接口不存在'))
      if (url.pathname.startsWith('/api/')) return send(404, '接口不存在')
      if (!['GET', 'HEAD'].includes(request.method)) return send(405, '请求方式不支持')
      const pathname = decodeURIComponent(url.pathname)
      const segments = pathname.split(/[\\/]/)
      if (segments.some(segment => segment.startsWith('.') || segment.includes('\0'))) return send(404, '页面不存在')
      let file = path.resolve(directory, '.' + pathname)
      const relative = path.relative(directory, file)
      if (relative.startsWith('..') || path.isAbsolute(relative)) return send(404, '页面不存在')
      let info = await stat(file).catch(() => null)
      if (!info?.isFile()) {
        // Vue 路由刷新仍返回入口，丢失的资源和配置文件不回退。
        if (path.extname(pathname)) return send(404, '文件不存在')
        file = path.join(directory, 'index.html')
        info = await stat(file).catch(() => null)
      }
      if (!info?.isFile()) return send(503, '网页尚未构建')
      response.writeHead(200, {
        'Content-Type': types[path.extname(file)] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'private, no-store',
      })
      if (request.method === 'HEAD') return response.end()
      const stream = createReadStream(file)
      stream.on('error', () => response.destroy())
      response.on('close', () => stream.destroy())
      stream.pipe(response)
    } catch {
      if (!response.headersSent) send(500, '服务处理失败，请稍后重试')
      else response.destroy()
    }
  })
  // 大文件上传限时两分钟，模型调用超时由服务端配置控制。
  server.requestTimeout = 120000
  return server
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000)
  const server = createAppServer()
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('Academic service listening on port ' + port))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(1), 10000).unref()
  })
}
