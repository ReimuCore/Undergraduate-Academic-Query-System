import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { DOMParser } from '@xmldom/xmldom'
import { parseGradeFile } from '../../src/services/imports/gradeParser.ts'
import { createTranscriptAttempts, groupAttempts, summarizeTranscript } from '../../src/services/transcript.ts'

globalThis.DOMParser = DOMParser

const root = fileURLToPath(new URL('../../', import.meta.url))
const { values } = parseArgs({ options: {
  run: { type: 'string', multiple: true }, port: { type: 'string', default: '5176' },
} })
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'))

async function main() {
  let directories = values.run?.map((directory) => path.resolve(directory))
  if (!directories?.length) {
    const base = path.join(root, '.local/llm-check')
    for (const name of (await readdir(base)).sort().reverse()) {
      const directory = path.join(base, name)
      try {
        const [result, report] = await Promise.all(['result.json', 'validation.json'].map((file) => readJson(path.join(directory, file))))
        if (result.schemaVersion === 3 && report.valid) { directories = [directory]; break }
      } catch { /* 跳过预提取或失败结果。 */ }
    }
  }
  if (!directories?.length) throw new Error('没有可展示的结果。先运行 llm:check，或用 --run 指定结果目录。')
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口无效')
  const routes = new Map([['/', [fileURLToPath(new URL('./viewer.html', import.meta.url)), 'text/html; charset=utf-8']]])
  const catalog = []
  for (const [index, directory] of directories.entries()) {
    const result = await readJson(path.join(directory, 'result.json'))
    const document = await readJson(path.join(directory, 'document.json'))
    catalog.push({ id: String(index), filename: document.filename, schemaVersion: result.schemaVersion })
    for (const name of ['result.json', 'validation.json', 'document.json']) {
      routes.set('/runs/' + index + '/' + name, [path.join(directory, name), 'application/json; charset=utf-8'])
    }
  }
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    if (pathname === '/transcript' && request.method === 'POST') {
      if (request.headers.origin && request.headers.origin !== 'http://127.0.0.1:' + port) { response.writeHead(403); response.end(); return }
      try {
        const chunks = []; let size = 0
        for await (const chunk of request) {
          size += chunk.length
          if (size > 10 * 1024 * 1024) throw new Error('成绩单不能超过 10 MB')
          chunks.push(chunk)
        }
        const bytes = Buffer.concat(chunks)
        const filename = path.basename(decodeURIComponent(String(request.headers['x-file-name'] ?? '')))
        const records = await parseGradeFile({ name: filename, size, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
        const views = []
        for (const [runIndex, directory] of directories.entries()) {
          const result = await readJson(path.join(directory, 'result.json'))
          result.plans.forEach((plan, planIndex) => {
            const attempts = createTranscriptAttempts(records, plan.courses, filename)
            views.push({ key: runIndex + ':' + planIndex, summary: summarizeTranscript(attempts), courseGroups: groupAttempts(attempts, row => row.courseCode).map(group => {
              const row = group.best ?? group.attempts[0]
              return { code: row.courseCode, name: row.courseName, attemptIds: group.attempts.map(row => row.id), bestRecordId: group.best?.id ?? null,
                matchStatus: row.transcriptMatch, notes: row.transcriptNotes, comparisonPending: group.comparisonPending }
            }) })
          })
        }
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        response.end(JSON.stringify({ schemaVersion: 1, filename, records, views }))
      } catch (error) {
        response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ error: error.message }))
      }
      return
    }
    if (request.method !== 'GET') { response.writeHead(405); response.end(); return }
    if (pathname === '/catalog.json') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify(catalog)); return
    }
    const entry = routes.get(pathname)
    if (!entry) { response.writeHead(404); response.end(); return }
    try {
      const bytes = await readFile(entry[0])
      response.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-store' })
      response.end(bytes)
    } catch { response.writeHead(500); response.end('Local result file could not be read') }
  })
  server.on('error', (error) => { console.error('本地查看页启动失败：' + error.code); process.exitCode = 1 })
  server.listen(port, '127.0.0.1', () => console.log('培养方案结构化结果 http://127.0.0.1:' + port + '/'))
}
main().catch((error) => { console.error(error.message); process.exitCode = 1 })
