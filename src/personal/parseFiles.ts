import JSZip from 'jszip'
import type { PersonalCategory, PersonalCourse, PersonalPlan, PersonalRecord } from './types'

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const TOURISM_CODES = new Set(['TMC002', 'TMC003', 'TMC007', 'TMC048', 'TMC051', 'TMC053', 'TMC054', 'TMC069'])

function xml(text: string) {
  const document = new DOMParser().parseFromString(text, 'application/xml')
  if (document.querySelector('parsererror')) throw new Error('文件中的表格 XML 无法读取')
  return document
}

function children(element: Element, name: string) {
  return Array.from(element.children).filter((child) => child.localName === name)
}

function wordText(cell: Element) {
  return Array.from(cell.getElementsByTagNameNS(WORD, 'p'))
    .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS(WORD, 't')).map((part) => part.textContent ?? '').join(''))
    .join(' ').trim()
}

function wordTable(table: Element) {
  let previous: string[] = []
  return children(table, 'tr').map((tr) => {
    const values: string[] = []
    for (const cell of children(tr, 'tc')) {
      const properties = children(cell, 'tcPr')[0]
      const spanNode = properties ? children(properties, 'gridSpan')[0] : undefined
      const mergeNode = properties ? children(properties, 'vMerge')[0] : undefined
      const span = Number(spanNode?.getAttributeNS(WORD, 'val') ?? 1)
      const column = values.length
      const continuation = mergeNode && mergeNode.getAttributeNS(WORD, 'val') !== 'restart'
      const value = continuation ? (previous[column] ?? wordText(cell)) : wordText(cell)
      for (let index = 0; index < span; index += 1) values.push(value)
    }
    previous = values
    return values
  })
}

function clean(value: string | undefined) {
  return (value ?? '').replace(/\s+/g, '').trim()
}

function number(value: string | undefined) {
  const parsed = Number(clean(value))
  return Number.isFinite(parsed) ? parsed : 0
}

function courseCategory(row: string[]) {
  const main = clean(row[2])
  const subgroup = clean(row[3])
  if (clean(row[0]) === '实践教学') return 'practical'
  if (main === '普通共同课') return 'common'
  if (main === '学科共同课') return 'disciplinary'
  if (main === '专业核心课') return 'core'
  if (main === '专业选修课') {
    if (subgroup === '限定选修课') return 'restricted'
    if (subgroup === '方向课程模块') return 'direction'
    return 'professional_other'
  }
  return null
}

export async function parsePlanFile(file: File): Promise<PersonalPlan> {
  if (!file.name.toLowerCase().endsWith('.docx')) throw new Error('当前只支持示例格式的 .docx 培养方案')
  if (file.size > 10 * 1024 * 1024) throw new Error('培养方案文件不能超过 10 MB')
  const zip = await JSZip.loadAsync(file)
  const part = zip.file('word/document.xml')
  if (!part) throw new Error('未找到 Word 正文')
  const document = xml(await part.async('text'))
  const tables = Array.from(document.getElementsByTagNameNS(WORD, 'tbl')).map(wordTable)
  const credits = tables.find((table) => table.some((row) => row.some((cell) => clean(cell) === '毕业总学分')))
  const courseRows = tables.find((table) => table.some((row) => row.some((cell) => clean(cell) === '课程号')))
  if (!credits || !courseRows) throw new Error('未找到示例培养方案中的学分要求表或课程表')
  const creditRows = credits.filter((row) => row.length >= 5)
  const findCredit = (match: (row: string[]) => boolean) => number(creditRows.find(match)?.[4])
  const categories: PersonalCategory[] = [
    { id: 'common', name: '普通共同课', requiredCredits: findCredit((row) => clean(row[2]) === '普通共同课') },
    { id: 'disciplinary', name: '学科共同课', requiredCredits: findCredit((row) => clean(row[2]) === '学科共同课') },
    { id: 'core', name: '专业核心课', requiredCredits: findCredit((row) => clean(row[2]) === '专业核心课') },
    { id: 'restricted', name: '限定选修课', requiredCredits: findCredit((row) => clean(row[3]) === '限定选修课程') },
    { id: 'direction', name: '方向课程模块', requiredCredits: findCredit((row) => clean(row[3]) === '方向课程模块') },
    { id: 'professional_other', name: '专业任意选修课', requiredCredits: findCredit((row) => clean(row[3]) === '专业任意选修课程') },
    { id: 'general_elective', name: '通识选修课', requiredCredits: creditRows.filter((row) => clean(row[2]) === '通识选修课').reduce((sum, row) => sum + number(row[4]), 0) },
    { id: 'personalized', name: '个性化课程', requiredCredits: findCredit((row) => clean(row[2]) === '个性化课程') },
    { id: 'practical', name: '实践教学环节', requiredCredits: findCredit((row) => clean(row[0]) === '实践教学环节' && clean(row[1]) === '小计') },
  ]
  const totalRequiredCredits = findCredit((row) => clean(row[0]) === '毕业总学分')
  const categoryTotal = categories.reduce((sum, category) => sum + category.requiredCredits, 0)
  if (!totalRequiredCredits || Math.abs(categoryTotal - totalRequiredCredits) > 0.01) {
    throw new Error('培养方案分类学分与毕业总学分不一致，请检查文件格式')
  }
  const courses: PersonalCourse[] = []
  for (const row of courseRows) {
    const code = clean(row[6])
    const categoryId = courseCategory(row)
    if (!code || !categoryId || !clean(row[7])) continue
    courses.push({
      code,
      name: row[7]!.trim(),
      credits: number(row[9]),
      suggestedTerm: row[8]?.trim() ?? '',
      categoryId,
      required: clean(row[1]) === '必修' || categoryId === 'practical',
    })
  }
  if (courses.length < 20) throw new Error('培养方案课程表读取不完整')
  const paragraphs = Array.from(document.getElementsByTagNameNS(WORD, 'p')).map((paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS(WORD, 't')).map((part) => part.textContent ?? '').join(''),
  )
  const heading = paragraphs.find((text) => text.includes('专业培养方案')) ?? ''
  const years = paragraphs.find((text) => text.includes('年入学适用')) ?? ''
  const major = heading.replace(/\s*专业培养方案.*/, '').trim() || '导入专业'
  const version = /20\d{2}(?=\s*[-—–]\s*20\d{2}年入学适用)/.exec(years)?.[0] ?? '待核实'
  return { name: `${major}专业培养方案`, version, totalRequiredCredits, categories, courses, sourceFile: file.name }
}

function columnIndex(reference: string) {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? ''
  return [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1
}

export async function parseGradeFile(file: File): Promise<PersonalRecord[]> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('当前只支持示例格式的 .xlsx 成绩单')
  if (file.size > 10 * 1024 * 1024) throw new Error('成绩单文件不能超过 10 MB')
  const zip = await JSZip.loadAsync(file)
  const sheetPart = Object.keys(zip.files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort()[0]
  if (!sheetPart) throw new Error('未找到成绩单工作表')
  const sharedPart = zip.file('xl/sharedStrings.xml')
  const shared = sharedPart
    ? Array.from(xml(await sharedPart.async('text')).getElementsByTagNameNS(SHEET, 'si')).map((item) => item.textContent ?? '')
    : []
  const document = xml(await zip.file(sheetPart)!.async('text'))
  const rows = Array.from(document.getElementsByTagNameNS(SHEET, 'row')).map((row) => {
    const values: string[] = []
    for (const cell of children(row, 'c')) {
      const index = columnIndex(cell.getAttribute('r') ?? '')
      if (index < 0) continue
      const raw = cell.getAttribute('t') === 'inlineStr'
        ? children(cell, 'is')[0]?.textContent ?? ''
        : children(cell, 'v')[0]?.textContent ?? ''
      values[index] = cell.getAttribute('t') === 's' ? shared[Number(raw)] ?? '' : raw
    }
    return values
  })
  const headers = rows[0] ?? []
  const at = (row: string[], name: string) => row[headers.indexOf(name)]?.trim() ?? ''
  for (const name of ['学年', '学期', '课程代码', '课程名称', '学分', '成绩']) {
    if (!headers.includes(name)) throw new Error(`成绩单缺少“${name}”列`)
  }
  const records = rows.slice(1).filter((row) => at(row, '课程代码')).map((row, index): PersonalRecord => ({
    id: `row-${index + 2}`,
    code: at(row, '课程代码'),
    name: at(row, '课程名称'),
    credits: Number(at(row, '学分')),
    academicYear: at(row, '学年'),
    term: at(row, '学期'),
    grade: at(row, '成绩'),
    examType: at(row, '成绩性质'),
    sourceCategory: at(row, '课程类别'),
    invalid: at(row, '是否成绩作废') === '是',
    categoryId: null,
    matchedPlanCode: null,
    assignmentSource: null,
  }))
  if (records.length === 0 || records.some((record) => !record.name || !Number.isFinite(record.credits) || record.credits < 0)) {
    throw new Error('成绩单课程记录不完整')
  }
  return records
}

export function assignRecords(records: PersonalRecord[], plan: PersonalPlan, tourismToPersonalized: boolean) {
  const planByCode = new Map(plan.courses.map((course) => [course.code, course]))
  return records.map((record): PersonalRecord => {
    const course = planByCode.get(record.code)
    if (course) return { ...record, categoryId: course.categoryId, matchedPlanCode: course.code, assignmentSource: 'plan' }
    if (tourismToPersonalized && TOURISM_CODES.has(record.code)) {
      return { ...record, categoryId: 'personalized', matchedPlanCode: null, assignmentSource: 'teacher' }
    }
    if (record.sourceCategory === '通识选修课') {
      return { ...record, categoryId: 'general_elective', matchedPlanCode: null, assignmentSource: 'transcript' }
    }
    return { ...record, categoryId: null, matchedPlanCode: null, assignmentSource: null }
  })
}
