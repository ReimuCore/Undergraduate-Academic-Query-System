import JSZip from 'jszip'
import type { PersonalRecord } from './types'

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const required = ['学年', '学期', '课程代码', '课程名称', '学分', '成绩']
const aliases: Record<string, string> = {
  课程号: '课程代码', 课程编号: '课程代码', 学年度: '学年', 修读学年: '学年', 修读学期: '学期',
  课程学分: '学分', 总评成绩: '成绩', 课程成绩: '成绩', 课程绩点: '绩点', 考试性质: '成绩性质',
  学生学号: '学号', 学生姓名: '姓名', 是否成绩: '是否成绩作废', 是否学位: '是否学位课程',
}
const clean = (value: string) => value.replace(/^\uFEFF/, '').trim()
const headerName = (value: string) => { const name = clean(value).replace(/\s/g, ''); return aliases[name] ?? name }
const numeric = (value: string) => value !== '' && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : null

function xml(text: string) {
  const document = new DOMParser().parseFromString(text, 'application/xml')
  if (document.getElementsByTagName('parsererror').length) throw new Error('Excel 表格 XML 无法读取')
  return document
}
async function xlsx(bytes: ArrayBuffer) {
  const zip = await JSZip.loadAsync(bytes)
  const sharedPart = zip.file('xl/sharedStrings.xml')
  const text = (node: Element) => Array.from(node.getElementsByTagNameNS(NS, 't')).map(item => item.textContent ?? '').join('')
  const shared = sharedPart ? Array.from(xml(await sharedPart.async('text')).getElementsByTagNameNS(NS, 'si')).map(text) : []
  const tables: string[][][] = []
  for (const part of Object.keys(zip.files).filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))) {
    const doc = xml(await zip.file(part)!.async('text'))
    const rows = Array.from(doc.getElementsByTagNameNS(NS, 'row')).map(row => {
      const values: string[] = []
      for (const cell of Array.from(row.getElementsByTagNameNS(NS, 'c'))) {
        const letters = /^[A-Z]+/.exec(cell.getAttribute('r') ?? '')?.[0]
        if (!letters) continue
        const index = [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1
        const raw = cell.getElementsByTagNameNS(NS, 'v')[0]?.textContent ?? ''
        values[index] = cell.getAttribute('t') === 's' ? shared[Number(raw)] ?? '' : cell.getAttribute('t') === 'inlineStr' ? text(cell) : raw
      }
      return values
    })
    if (rows.some(row => required.every(key => row.map(headerName).includes(key)))) tables.push(rows)
  }
  if (!tables.length) throw new Error('Excel 中没有找到教务成绩表头')
  // 多个有效工作表依次保留，后续检查是否混入其他学生。
  return tables
}

function decode(bytes: Uint8Array) {
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8'
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes) }
}

/** 带引号的制表符文本；保留空列，支持字段内换行和双引号转义。 */
export function parseTabText(text: string) {
  const rows: string[][] = [], row: string[] = []
  let value = '', quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { value += '"'; index++ }
      else if (quoted || value === '') quoted = !quoted
      else value += char
    } else if (!quoted && (char === '\t' || char === '\n' || char === '\r')) {
      row.push(value); value = ''
      if (char !== '\t') { rows.push([...row]); row.length = 0; if (char === '\r' && text[index + 1] === '\n') index++ }
    } else value += char
  }
  if (quoted) throw new Error('TXT 引号没有闭合，请重新导出成绩单')
  if (value || row.length) { row.push(value); rows.push(row) }
  return rows
}

function dbf(bytes: Uint8Array) {
  if (bytes.length < 33) throw new Error('DBF 文件头不完整')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (![0x03, 0x30, 0x31, 0x32, 0x83, 0xf5].includes(bytes[0]!)) throw new Error('不支持该 DBF 版本，请使用教务系统导出的 DBF')
  const count = view.getUint32(4, true), header = view.getUint16(8, true), length = view.getUint16(10, true)
  if (header < 33 || header > bytes.length || length < 2 || header + count * length > bytes.length) throw new Error('DBF 文件长度或记录数不正确，文件可能已损坏')
  const decoder = new TextDecoder('gb18030', { fatal: true })
  const fields: Array<{ name: string; length: number; offset: number }> = []
  let offset = 1, end = 32
  for (; end + 32 <= header && bytes[end] !== 13; end += 32) {
    const rawName = bytes.subarray(end, end + 11), zero = rawName.indexOf(0)
    const name = decoder.decode(rawName.subarray(0, zero < 0 ? rawName.length : zero)).trim()
    const type = String.fromCharCode(bytes[end + 11]!), size = bytes[end + 16]!
    if (!['C', 'N', 'F', 'L', 'D'].includes(type) || !size) throw new Error('DBF 存在不支持的字段类型 ' + type)
    fields.push({ name, length: size, offset }); offset += size
  }
  if (bytes[end] !== 13 || offset !== length) throw new Error('DBF 字段定义与记录长度不一致')
  const rows = [fields.map(field => field.name)]
  rows[0]!.push('__已删除')
  for (let index = 0; index < count; index++) {
    const start = header + index * length, flag = bytes[start]
    if (flag !== 32 && flag !== 42) throw new Error('DBF 记录标记无效')
    const values = fields.map(field => decoder.decode(bytes.subarray(start + field.offset, start + field.offset + field.length)).replace(/\0/g, '').trim())
    values.push(flag === 42 ? '是' : '否'); rows.push(values)
  }
  return rows
}

function hash(value: string) {
  let hash = 2166136261
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return (hash >>> 0).toString(16)
}

function recordsFrom(tables: string[][][]): PersonalRecord[] {
  const records: PersonalRecord[] = [], occurrences = new Map<string, number>(), students = new Set<string>()
  for (const rows of tables) {
    const headerIndex = rows.findIndex(row => required.every(name => row.map(headerName).includes(name)))
    if (headerIndex < 0) throw new Error('表头须包含学年、学期、课程代码、课程名称、学分和成绩')
    const headers = rows[headerIndex]!.map(headerName)
    const duplicates = headers.filter((name, index) => name && headers.indexOf(name) !== index)
    if (duplicates.length) throw new Error('成绩单表头存在重复字段：' + [...new Set(duplicates)].join('、') + '，请保留唯一的数据列')
    for (const [index, row] of rows.slice(headerIndex + 1).entries()) {
      const fields = Object.fromEntries(headers.map((name, index) => [name, clean(row[index] ?? '')]).filter(([name]) => name))
      const at = (key: string) => fields[key] ?? ''
      const code = at('课程代码').replace(/\s/g, '')
      if (!code) {
        if (at('课程名称') && numeric(at('学分')) != null) throw new Error('第 ' + (headerIndex + index + 2) + ' 行缺少课程代码')
        continue
      }
      if (headerName(code) === '课程代码') continue
      const credits = numeric(at('学分')), gradePoint = numeric(at('绩点')), grade = at('成绩')
      if (!at('课程名称') || credits == null || credits > 30) throw new Error('第 ' + (headerIndex + index + 2) + ' 行的课程名称或学分无效')
      if (numeric(grade) != null && numeric(grade)! > 100) throw new Error('课程 ' + code + ' 的成绩超过 100')
      if (/^-\d/.test(grade)) throw new Error('课程 ' + code + ' 的成绩小于 0')
      if (at('绩点') && gradePoint == null) throw new Error('课程 ' + code + ' 的绩点不是有效数字')
      if (at('学号')) students.add(at('学号'))
      const invalid = ['是', 'true', '1', '作废'].includes(at('是否成绩作废').toLowerCase()) || at('__已删除') === '是'
      const record: PersonalRecord = {
        id: '', code, name: at('课程名称'), credits, academicYear: at('学年'), term: at('学期'), grade,
        examType: at('成绩性质'), sourceCategory: at('课程类别'), invalid, gradePoint,
        weightedGradePoint: numeric(at('学分绩点')), courseNature: at('课程性质'), courseGroup: at('课程归属'),
        gradeNote: at('成绩备注'), teachingClass: at('教学班'), rawFields: fields,
      }
      const key = hash(JSON.stringify([at('学号'), code, record.academicYear, record.term, credits, grade, gradePoint, record.examType, record.teachingClass, invalid]))
      const occurrence = (occurrences.get(key) ?? 0) + 1; occurrences.set(key, occurrence)
      record.id = 'transcript-' + key + '-' + occurrence
      records.push(record)
    }
  }
  if (students.size > 1) throw new Error('文件中包含多个学生，请分别导出后导入')
  if (!records.length) throw new Error('成绩单中没有课程记录')
  return records
}

/** 三种教务导出使用同一结构化流程，不发送到模型或远程服务。 */
export async function parseGradeFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<PersonalRecord[]> {
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (!['xlsx', 'dbf', 'txt'].includes(extension ?? '')) throw new Error('请选择 .xlsx、.dbf 或 .txt 教务成绩单')
  if (file.size > 10 * 1024 * 1024) throw new Error('成绩单文件不能超过 10 MB')
  const buffer = await file.arrayBuffer()
  if (buffer.byteLength !== file.size) throw new Error('成绩单文件未读取完整')
  const bytes = new Uint8Array(buffer)
  return recordsFrom(extension === 'xlsx' ? await xlsx(buffer) : [extension === 'dbf' ? dbf(bytes) : parseTabText(decode(bytes))])
}
