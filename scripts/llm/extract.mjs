import { readFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

function children(element, name) {
  return Array.from(element.childNodes).filter((child) => child.nodeType === 1 && (!name || child.localName === name))
}

function paragraphText(element) {
  return Array.from(element.getElementsByTagNameNS(WORD, 't')).map((part) => part.textContent).join('')
}

function cellText(element) {
  return Array.from(element.getElementsByTagNameNS(WORD, 'p')).map(paragraphText).join('\n').trim()
}

async function extractWord(bytes) {
  const archive = await JSZip.loadAsync(bytes)
  const part = archive.file('word/document.xml')
  if (!part) throw new Error('Word 文件没有正文 XML')
  const parser = new DOMParser({ onError: (_level, message) => { throw new Error('Word XML 无法读取。' + message) } })
  const document = parser.parseFromString(await part.async('text'), 'application/xml')
  const body = document.getElementsByTagNameNS(WORD, 'body')[0]
  if (!body) throw new Error('Word 文件没有正文')
  const blocks = []
  let paragraphCount = 0
  let tableCount = 0
  for (const element of children(body)) {
    if (element.localName === 'p') {
      const text = paragraphText(element).trim()
      if (text) blocks.push({ locator: 'word:p' + ++paragraphCount, text })
    } else if (element.localName === 'tbl') {
      tableCount += 1
      let previous = []
      let rowNumber = 0
      for (const row of children(element, 'tr')) {
        const values = []
        for (const cell of children(row, 'tc')) {
          const properties = children(cell, 'tcPr')[0]
          const span = Number(properties && children(properties, 'gridSpan')[0]?.getAttributeNS(WORD, 'val') || 1)
          if (!Number.isInteger(span) || span < 1 || span > 1000) throw new Error('Word 合并单元格跨度无效')
          const merge = properties && children(properties, 'vMerge')[0]
          const continuation = merge && merge.getAttributeNS(WORD, 'val') !== 'restart'
          const text = cellText(cell)
          for (let index = 0; index < span; index += 1) {
            values.push(continuation ? previous[values.length] ?? text : text)
          }
        }
        previous = values
        blocks.push({ locator: 'word:t' + tableCount + '.r' + ++rowNumber, cells: values })
      }
    }
  }
  const imageCount = document.getElementsByTagNameNS(WORD, 'drawing').length
    + document.getElementsByTagNameNS(WORD, 'pict').length
  return {
    blocks,
    warnings: imageCount ? ['Word 包含 ' + imageCount + ' 个绘图或图片，图中的独有文字未提取。'] : [],
  }
}

async function extractPdf(bytes) {
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false })
  const document = await loading.promise
  const blocks = []
  const warnings = []
  try {
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index)
      const content = await page.getTextContent()
      const items = content.items.filter((item) => item.str?.trim())
        .sort((left, right) => right.transform[5] - left.transform[5] || left.transform[4] - right.transform[4])
      const rows = []
      for (const item of items) {
        const row = rows.at(-1)
        if (row && Math.abs(row.y - item.transform[5]) < 3) row.items.push(item)
        else rows.push({ y: item.transform[5], items: [item] })
      }
      const text = rows.map((row) => row.items.sort((a, b) => a.transform[4] - b.transform[4]).map((item) => item.str).join(' | ')).join('\n')
      blocks.push({ locator: 'pdf:p' + index, text })
      if (!text.trim()) warnings.push('PDF 第 ' + index + ' 页未提取到文字，可能需要图像识别。')
      const operations = await page.getOperatorList()
      if (operations.fnArray.some((operation) => [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].includes(operation))) {
        warnings.push('PDF 第 ' + index + ' 页含图片，图中的独有文字未提取。')
      }
    }
  } finally {
    await loading.destroy()
  }
  return { blocks, warnings }
}

export async function extractDocument(file) {
  const extension = path.extname(file).toLowerCase()
  if (!['.docx', '.pdf'].includes(extension)) throw new Error('请选择 .docx 或 .pdf 文件')
  const bytes = await readFile(file)
  if (extension === '.pdf' && !bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('文件内容不是有效的 PDF')
  const result = extension === '.docx' ? await extractWord(bytes) : await extractPdf(bytes)
  if (!result.blocks.some((block) => block.text?.trim() || block.cells?.some((cell) => cell.trim()))) {
    throw new Error('文件中未提取到可供模型处理的文字')
  }
  return { filename: path.basename(file), ...result }
}
