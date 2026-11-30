import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { extractDocument } from '../llm/extract.mjs'

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const sourceRoot = process.argv[2]
if (!sourceRoot) throw new Error('用法：node scripts/fixtures/generate.mjs <培养方案参考目录> [输出目录]')
const out = path.resolve(process.argv[3] ?? path.join(project, '测试数据/多学院测试'))
const runtime = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies')
const modules = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES ?? path.join(runtime, 'node/node_modules')
const requireRuntime = createRequire(path.join(modules, '../package.json'))
const { Workbook, SpreadsheetFile } = await import(pathToFileURL(requireRuntime.resolve('@oai/artifact-tool')))
const python = process.env.CODEX_PRIMARY_RUNTIME_PYTHON ?? path.join(runtime, 'python/python.exe')
const headers = ['学年', '学期', '课程代码', '课程名称', '课程性质', '学分', '成绩备注', '绩点', '成绩性质', '是否学位课程', '开课学院', '课程标记', '课程类别', '课程归属', '教学班', '任课教师', '考核方式', '学号', '姓名', '学生标记', '成绩', '是否成绩作废', '学分绩点']
const configs = [
  { id: '01_计算机_毕业前与跨方向选修', source: '计算机科学与技术学院/2023计算机科学与技术/2023计算机科学与技术培养方案.docx', table: 5, codeIndex: 3, major: '计算机科学与技术', year: 2023, student: '2312199901', name: '林知远', college: '计算机科学与技术学院', cutoff: '假设 2027 年 7 月毕业前', total: 168 },
  { id: '02_旅游管理_重修缓考与分类缺口', source: '旅游与城乡规划学院/2023旅游管理/旅游管理培养方案 定稿 0903.docx', table: 4, codeIndex: 4, major: '旅游管理', year: 2023, student: '2315109902', name: '陈若宁', college: '旅游与城乡规划学院', cutoff: '2026 年秋季，毕业实习与论文尚未修读', total: 161 },
  { id: '03_应用统计_在修与不同课号同名课程', source: '统计与数据科学学院/2026应用统计学/2023应用统计培养方案-初稿5.06.docx', table: 3, codeIndex: 3, major: '应用统计学', year: 2024, student: '2413209903', name: '周亦安', college: '统计与数据科学学院', cutoff: '2026 年秋季阶段性导出，含在修记录', total: 162 },
]
const termNumber = term => {
  if (term === '任意') return 5
  const match = /^([一二三四])([12])$/.exec(term)
  if (!match) throw new Error('未定义的建议学期：' + term)
  return '一二三四'.indexOf(match[1]) * 2 + Number(match[2])
}
const point = score => typeof score !== 'number' ? null : score < 60 ? 0 : score >= 90 ? 4 : score >= 85 ? 3.7 : score >= 82 ? 3.3 : score >= 78 ? 3 : score >= 75 ? 2.7 : score >= 72 ? 2.3 : score >= 68 ? 2 : score >= 64 ? 1.5 : 1
const round = value => Math.round(value * 10000) / 10000
const results = []

await fs.mkdir(out, { recursive: true })
await fs.mkdir(path.join(project, '.local/project-cleanup/previews'), { recursive: true })

for (const [index, config] of configs.entries()) {
  const sourceFile = path.join(sourceRoot, config.source)
  const document = await extractDocument(sourceFile)
  const catalog = []
  let group = ''
  for (const block of document.blocks.filter(block => block.locator.startsWith(`word:t${config.table}.`))) {
    const cells = block.cells, i = config.codeIndex
    if (!/^[A-Z]{2,}\d+[A-Z]?$/i.test(cells[i] ?? '')) {
      if (index === 1 && /选修课$/.test(cells[i] ?? '')) group = cells[i]
      continue
    }
    const category = cells[2].replace(/\s/g, '')
    catalog.push({ code: cells[i], name: cells[i + 1], term: termNumber(cells[i + 2]), credits: Number(cells[i + 3]),
      elective: /选修/.test(cells[1]), category,
      group: index === 1 && /选修/.test(cells[1]) ? group : '', locator: block.locator })
  }
  if (!catalog.length || catalog.some(course => !Number.isFinite(course.credits))) throw new Error('课程目录读取失败')
  const byCode = code => { const value = catalog.find(course => course.code === code); if (!value) throw new Error('原文无课程：' + code); return value }
  const attempts = []
  const add = (course, score, overrides = {}) => {
    const term = overrides.term ?? course.term
    const year = config.year + Math.floor((term - 1) / 2)
    const credits = overrides.credits ?? course.credits
    const code = overrides.code ?? course.code
    const gp = index === 2 ? null : Object.hasOwn(overrides, 'point') ? overrides.point : point(score)
    const fields = { 学年: `${year}-${year + 1}`, 学期: (term - 1) % 2 + 1, 课程代码: code,
      课程名称: overrides.name ?? course.name, 课程性质: overrides.nature ?? (course.elective ? '选修' : '必修'), 学分: credits,
      成绩备注: overrides.note ?? '', 绩点: gp ?? '', 成绩性质: overrides.exam ?? '正常考试', 是否学位课程: '否', 开课学院: config.college,
      课程标记: '主修', 课程类别: overrides.category ?? course.category, 课程归属: overrides.group ?? course.group ?? '',
      教学班: `(${year}-${year + 1}-${(term - 1) % 2 + 1})-${code}-01`, 任课教师: '模拟教师', 考核方式: typeof score === 'string' && score ? '考查' : '考试',
      学号: config.student, 姓名: config.name, 学生标记: '', 成绩: score, 是否成绩作废: overrides.invalid ? '是' : '否', 学分绩点: gp == null ? '' : round(gp * credits) }
    attempts.push({ fields, origin: { code: course.code, name: course.name, credits: course.credits, locator: course.locator ?? null }, kind: overrides.kind ?? '方案目录' })
  }
  const extra = (code, name, credits, term, category, group, score, nature = '公选') => add({ code, name, credits, term, category, group, elective: true }, score, { group, nature, kind: '目录外模拟选课' })
  const policy = count => { for (let n = 1; n <= count; n++) add({ code: `IPT009${String(n).padStart(2, '0')}`, name: `形势与政策(${n})`, credits: 0, term: n, category: '普通共同课', elective: false }, 88 + n, { kind: '模拟分学期考核' }) }
  const notes = []

  if (index === 0) {
    const electives = new Set(['CST039', 'CST056', 'CST017', 'CST021', 'CST020', 'CST054', 'CST009', 'CST028', 'CST027', 'SEG052', 'CST061', 'CST038', 'CST060', 'SEG005', 'SEG007'])
    for (const [n, course] of catalog.entries()) {
      if (course.elective && !electives.has(course.code)) continue
      const overrides = course.code === 'MHC002' ? { name: '大学生心理健康教育' } : course.code === 'CST060' ? { code: 'WEBLEGACY01' } : {}
      if (/^MPE00[3-6]$/.test(course.code)) { overrides.code = 'PESIM' + course.term; overrides.name = ['篮球', '羽毛球', '跆拳道', '健美操'][course.term - 1] }
      add(course, course.code === 'CST050' ? 54 : 89 + n % 9, overrides)
    }
    add(byCode('CST050'), 82, { term: 3, exam: '补考一' })
    add(byCode('CST050'), 76, { term: 4, exam: '重修' })
    policy(8)
    for (const [code, name, credit, term, group] of [['GENSIM101', '中国古典文学导读', 2, 1, '文学、历史、哲学'], ['GENSIM102', '生活中的经济学', 2, 2, '经济、管理、法律'], ['GENSIM103', '中国音乐欣赏', 1, 2, '公共艺术'], ['GENSIM104', '中国共产党历史', 1, 3, '五史课程'], ['GENSIM105', '天文学与宇宙探索', 2, 4, '自然、工程、技术'], ['GENSIM106', '创新思维训练', 2, 5, '创新、创意、创业'], ['GENSIM107', '跨文化沟通', 2, 6, '写作、认知、表达']]) extra(code, name, credit, term, '通识选修课', group, 93)
    extra('PERSIM101', '摄影基础', 2, 3, '个性化课程', '', 95, '任选')
    extra('PERSIM102', '电子商务概论', 2, 5, '个性化课程', '', 91, '任选')
    notes.push('假设毕业前已完成全部必修；选择视觉计算与智慧商务方向，17.5 学分；限定选修 9 学分；专业其他选修 7 学分，另外跨方向选修 Java 3 学分。不是把两个方向都修满。',
      'CST050 数据结构有 54、82、76 三次成绩，最高为 82，不取最后一次 76；学分只计一次。',
      '体育按篮球、羽毛球、跆拳道、健美操列出，课号为模拟项目课号；原对应课号和建议学期在来源表中。',
      'MHC002 使用名称“大学生心理健康教育”，原方案为“大学生心理健康”；WEBLEGACY01 名称与 CST060 Web开发技术相同，课号不同。',
      '8 条形势与政策分学期成绩各 0 学分，同时存在教务总评 IPT009 的 2 学分；总评分数独立给定，不由脚本平均分项产生。',
      '通识 12 学分、个性化 4 学分；课程目录外具体科目为虚构选课。按模拟认定关系，原始通过学分共 171（含跨方向多修 3 学分）。')
  } else if (index === 1) {
    const electives = new Set(['TMC056', 'HMC011', 'TMC004', 'TMC030', 'TMC026', 'TMC029', 'TMC019', 'TMC057', 'TMC058', 'TMC021', 'TMC059', 'TMC024', 'TMC014', 'TMC042', 'TMC060', 'TMC049', 'TMC036', 'TMC041'])
    for (const [n, course] of catalog.entries()) {
      if (course.term > 6 || course.elective && !electives.has(course.code)) continue
      const score = course.code === 'TMC005' ? 54 : course.code === 'MAT008' ? 0 : course.code === 'ECO103' ? '' : course.code === 'TMC006' ? '' : course.code === 'TMC030' ? 82 : 68 + n % 22
      const overrides = course.code === 'MAT008' ? { note: '缓考', point: null } : course.code === 'ECO103' || course.code === 'TMC006' ? { note: '缓考', point: null } : {}
      add(course, score, overrides)
    }
    add(byCode('TMC005'), 68, { term: 5, exam: '补考一' })
    add(byCode('TMC005'), 61, { term: 6, exam: '重修' })
    add(byCode('MAT008'), 74, { term: 3, exam: '缓考' })
    add(byCode('ECO103'), 0, { term: 4, exam: '缓考' })
    add(byCode('TMC030'), 99, { term: 5, invalid: true })
    policy(6)
    extra('GENSIM201', '科学技术与社会', 2, 1, '通识选修课', '自然、工程、技术', 78)
    extra('GENSIM202', '中国文化史', 2, 2, '通识选修课', '文学、历史、哲学', 84)
    extra('GENSIM203', '中华人民共和国史', 1, 3, '通识选修课', '五史课程', 81)
    extra('GENSIM204', '逻辑与批判性思维', 3, 4, '通识选修课', '写作、认知、表达', 76)
    extra('GENSIM205', '生活中的法律', 2, 5, '通识选修课', '经济、管理、法律', 73)
    extra('GENSIM206', '创新设计思维', 2, 6, '通识选修课', '创新、创意、创业', 89)
    extra('PERSIM201', '摄影基础', 2, 3, '个性化课程', '', 83, '任选')
    extra('PERSIM202', '跨文化交流', 2, 5, '个性化课程', '', 86, '任选')
    extra('EXTRASIM201', '电路基础', 3, 5, '', '', 77, '选修')
    notes.push('假设修至第三学年结束，第四学年的形势与政策总评、毕业实习和毕业论文尚无成绩。',
      'TMC005 旅游企业财务管理 54→68→61，最高 68；TMC030 旅游统计分析的 99 分已作废，应采用有效的 82 分。',
      'MAT008 微积分II(下)先出现“0 分、备注缓考”，后续缓考考试 74 分；旧占位不再阻塞。ECO103 先缓考无分，后续缓考考试真实 0 分，仍未通过。TMC006 只有缓考无分，应保持待出分。',
      '专业选修通过 42 学分，但管理技能 17、综合管理 16、行业管理仅 2、其他 7；行业管理要求至少 4，不能仅凭专业选修总量判定完成。',
      '通识选修通过 12 学分，但没有公共艺术；不能把艺术题材或其他模块自动当成公共艺术资格。',
      'EXTRASIM201 电路基础没有类别或对应依据，应留待人工核对；不应因有分数就直接计入毕业类别。')
  } else {
    const electives = new Set(['BDS007', 'SAT065', 'BDS015', 'BDS014', 'STA032', 'STA053', 'MAM014'])
    for (const [n, course] of catalog.entries()) {
      if (course.term > 5 || course.elective && !electives.has(course.code)) continue
      const score = course.code === 'MAT022' ? 48 : course.code === 'STA003' ? 0 : course.code === 'STA079' ? '' : course.code === 'DAE001' ? '优秀' : course.code === 'DAE002' ? '良好' : 65 + n % 28
      const overrides = course.code === 'MHC001' ? { name: '大学生心理健康' } : course.code === 'STA043' ? { code: 'STA043OLD' } : course.code === 'MAT024' ? { credits: 3 } : course.code === 'STA079' ? { note: '在修' } : {}
      add(course, score, overrides)
    }
    add(byCode('MAT022'), 57, { term: 3, exam: '补考一' })
    add(byCode('MAT022'), 0, { term: 4, exam: '重修' })
    extra('GENSIM301', '生活中的经济学', 2, 1, '通识选修课', '经济、管理、法律', 81)
    extra('GENSIM302', '中国古典文学导读', 2, 2, '通识选修课', '文学、历史、哲学', 86)
    extra('GENSIM303', '音乐欣赏', 1, 3, '通识选修课', '公共艺术', '合格')
    extra('GENSIM304', '创新方法与实践', 1, 4, '通识选修课', '创新、创意、创业', 77)
    extra('PERSIM301', '商务沟通', 2, 4, '个性化课程', '', 82, '任选')
    notes.push('2024 级、修至第三学年第一学期的阶段性成绩。当前学期可以同时包含已出分课程与在修课程。',
      'DAE001 与 DAE002 名称均为“艺术实践”，各 0.5 学分，是方案中两门不同的必修课，不能仅按课程名去重。',
      'MAT022 数学分析(II) 48→57→0，汇总最高 57，仍未通过且只列一次；STA003 概率论是真实 0 分；STA079 应用多元统计分析成绩空、备注在修。',
      'MAT024 高等代数I成绩单为 3 学分，方案为 4 学分，模拟旧版学分差异，必须核对，不强行补成 4。',
      'MHC001 为同课号名称差异；STA043OLD 为同名异码。原始字段必须保留。',
      '所有绩点字段均空，模拟未提供绩点的教务导出；GPA 应无数值。文字成绩保留原值，不用百分制替换。',
      '专业选修只修一部分，通识仅 6 学分、个性化仅 2 学分，毕业论文等尚未修读。',
      '原文是 2023 版、适用 2023–2026 年入学，文件夹的 2026 不作为版本依据。原文的 113/49 与分类表、课程表的 116/46 学分构成不一致；公共艺术与创新模块的文字要求也有差异，须保留待核对，不在测试数据中消除矛盾。')
  }

  attempts.sort((a, b) => b.fields.学年.localeCompare(a.fields.学年) || b.fields.学期 - a.fields.学期 || b.fields.课程代码.localeCompare(a.fields.课程代码))
  const dir = path.join(out, config.id)
  await fs.mkdir(dir, { recursive: true })
  await fs.copyFile(sourceFile, path.join(dir, path.basename(config.source)))
  const values = [headers, ...attempts.map(attempt => headers.map(header => attempt.fields[header]))]
  const workbook = Workbook.create(), sheet = workbook.worksheets.add('成绩单')
  sheet.showGridLines = false
  const region = sheet.getRange(`A1:W${values.length}`)
  region.values = values
  region.format.font = { name: 'Microsoft YaHei', size: 10, color: '#243247' }
  region.format.rowHeight = 24
  region.format.verticalAlignment = 'center'
  sheet.getRange('A1:W1').format = { fill: '#24445E', font: { name: 'Microsoft YaHei', size: 10, bold: true, color: '#FFFFFF' }, rowHeight: 36, wrapText: true, horizontalAlignment: 'center' }
  const widths = [20, 7, 19, 52, 11, 8, 13, 9, 13, 12, 25, 10, 18, 27, 39, 13, 11, 17, 12, 12, 10, 14, 11]
  for (let col = 0; col < widths.length; col++) sheet.getRangeByIndexes(0, col, values.length, 1).format.columnWidth = widths[col]
  sheet.getRange(`A2:A${values.length}`).format.horizontalAlignment = 'left'
  for (const column of ['B', 'F', 'H', 'W']) sheet.getRange(`${column}2:${column}${values.length}`).setNumberFormat(column === 'B' ? '0' : column === 'F' ? '0.0' : '0.00')
  sheet.getRange(`R2:R${values.length}`).setNumberFormat('@')
  sheet.freezePanes.freezeRows(1)
  sheet.tables.add(`A1:W${values.length}`, true, 'TranscriptRecords').style = 'TableStyleLight9'
  workbook.recalculate()
  const inspection = await workbook.inspect({ kind: 'table', range: '成绩单!A1:I4', include: 'values', tableMaxRows: 4, tableMaxCols: 9 })
  await fs.writeFile(path.join(project, '.local/project-cleanup', config.id + '-inspect.jsonl'), inspection.ndjson)
  const preview = await workbook.render({ sheetName: '成绩单', range: 'A1:I12', scale: 1, format: 'png' })
  await fs.writeFile(path.join(project, '.local/project-cleanup/previews', config.id + '.png'), new Uint8Array(await preview.arrayBuffer()))
  await (await SpreadsheetFile.exportXlsx(workbook)).save(path.join(dir, '成绩单.xlsx'))
  await fs.rm(path.join(dir, '成绩单.xlsx.inspect.ndjson'), { force: true })
  const sourceHash = createHash('sha256').update(await fs.readFile(sourceFile)).digest('hex')
  const manifest = { ...config, sourceHash, headers, attempts, catalog, notes }
  await fs.writeFile(path.join(dir, '数据来源与场景.json'), JSON.stringify(manifest, null, 2))
  const writeLegacy = spawnSync(python, ['-c', String.raw`
import json, struct, pathlib, sys
folder=pathlib.Path(sys.argv[1]); data=json.loads((folder/'数据来源与场景.json').read_text(encoding='utf-8'))
headers=data['headers']; rows=[[r['fields'][h] for h in headers] for r in data['attempts']]
quote=lambda v:'"'+str(v).replace('"','""')+'"' if any(c in str(v) for c in '\t\r\n"') else str(v)
text='\r\n'.join('\t'.join(quote(v) for v in r) for r in [headers]+rows)+'\r\n'
encoding=['utf-8-sig','utf-16','gbk'][int(sys.argv[2])]
(folder/'成绩单.txt').write_bytes(text.encode(encoding))
fields=[]
for i,h in enumerate(headers):
    name={'是否成绩作废':'是否成绩','是否学位课程':'是否学位'}.get(h,h)
    numeric=h in ('学期','学分','绩点','学分绩点')
    size=12 if numeric else max(12,max([len(str(r[i]).encode('gbk')) for r in rows]+[1]))
    if len(name.encode('gbk'))>10 or size>254: raise ValueError('DBF field too wide: '+h)
    fields.append((name,'N' if numeric else 'C',size,0 if h=='学期' else 2 if numeric else 0))
length=1+sum(f[2] for f in fields); header=32+32*len(fields)+1
buf=bytearray(header+length*len(rows)+1);buf[0:4]=bytes([3,126,11,29]);struct.pack_into('<IHH',buf,4,len(rows),header,length);buf[29]=0x7A
for i,(name,kind,size,precision) in enumerate(fields):
    offset=32+i*32;name=name.encode('gbk');buf[offset:offset+len(name)]=name;buf[offset+11]=ord(kind);buf[offset+16]=size;buf[offset+17]=precision
buf[header-1]=13
for i,row in enumerate(rows):
    start=header+i*length;buf[start]=32;pos=start+1
    for v,(_,kind,size,precision) in zip(row,fields):
        value=str(v).encode('gbk');value=value.rjust(size,b' ') if kind=='N' else value.ljust(size,b' ')
        buf[pos:pos+size]=value;pos+=size
buf[-1]=26;(folder/'成绩单.dbf').write_bytes(buf)
` , dir, String(index)], { encoding: 'utf8' })
  if (writeLegacy.status !== 0) throw new Error(writeLegacy.stderr)
  const grouped = new Map()
  for (const attempt of attempts) {
    const f = attempt.fields
    if (f.是否成绩作废 === '是' || f.成绩备注 === '缓考' || f.成绩 === '') continue
    const code = attempt.origin.code
    const previous = grouped.get(code)
    if (!previous || typeof f.成绩 === 'number' && f.成绩 > previous.成绩) grouped.set(code, f)
  }
  const best = [...grouped.values()]
  const passed = best.filter(f => typeof f.成绩 === 'number' ? f.成绩 >= 60 : ['优秀', '良好', '中等', '及格', '合格', '通过'].includes(f.成绩))
  const averageRows = passed.filter(f => typeof f.成绩 === 'number' && f.学分 > 0)
  const pointRows = best.filter(f => typeof f.绩点 === 'number' && f.学分 > 0)
  const control = { records: attempts.length, rawCourseCodes: new Set(attempts.map(r => r.fields.课程代码)).size,
    comparison: '按本文件模拟来源关联人工分组；以下为成绩单通过学分和成绩统计，不等同于最终毕业认定学分。',
    earnedTranscriptCredits: round(passed.reduce((s, f) => s + f.学分, 0)),
    passedAverage: round(averageRows.reduce((s, f) => s + f.成绩 * f.学分, 0) / averageRows.reduce((s, f) => s + f.学分, 0)),
    gpa: pointRows.length ? round(pointRows.reduce((s, f) => s + f.绩点 * f.学分, 0) / pointRows.reduce((s, f) => s + f.学分, 0)) : null,
    bestScores: Object.fromEntries([...grouped].map(([code, f]) => [code, f.成绩])) }
  await fs.writeFile(path.join(dir, '预期核对.json'), JSON.stringify(control, null, 2))
  await fs.writeFile(path.join(dir, '场景说明.md'), `# ${config.major}测试场景\n\n学生：${config.name}（虚构），${config.student}，${config.year} 级。${config.cutoff}。\n\n培养方案：${path.basename(config.source)}，毕业最低 ${config.total} 学分。\n\n${notes.map(note => '- ' + note).join('\n')}\n\n## 统计核对\n\n原始记录 ${control.records} 条，原始课号 ${control.rawCourseCodes} 个；按来源关联、取最高有效成绩后，通过学分 ${control.earnedTranscriptCredits}，已通过均分 ${control.passedAverage}，GPA ${control.gpa ?? '未提供'}。这些是成绩单统计，不是最终毕业认定。\n\nExcel、DBF、TXT 为同一份数据，任选其一导入即可。原文课程来源位置与变更记录见“数据来源与场景.json”；逐课最高成绩见“预期核对.json”。\n`, 'utf8')
  results.push({ id: config.id, major: config.major, records: control.records, credits: control.earnedTranscriptCredits, average: control.passedAverage, gpa: control.gpa })
  console.log(JSON.stringify(results.at(-1)))
}
await fs.writeFile(path.join(out, '说明.md'), `# 三组跨学院测试数据\n\n每组包含一份原培养方案、一名虚构学生的成绩单（Excel、DBF、TXT 三种等价格式）、场景说明、原文来源记录及预期核对结果。每次选择一种成绩格式即可，不要把三种当成三份追加记录。\n\n| 组别 | 学生情况与重点 |\n| --- | --- |\n| 01 计算机 | 毕业前高分、方向一完整、跨方向多修、同名异码、体育项目名、8 次政策考核与总评 |\n| 02 旅游管理 | 重修最高分、作废高分、缓考后通过与零分、选修总量够但子类不足、方案外课程 |\n| 03 应用统计 | 在修与真实零分、连续失败、不同课号同名艺术实践、等级成绩、缺少 GPA、学分冲突与原文矛盾 |\n\n## 使用\n\n在档案导入中选择同组培养方案和成绩单，核对场景后再保存。计算机文件含多种培养类型，应选择四年制普通本科方案，不能选择第二学士等其他方案。首次解析方案仍可能产生 API 开销；本次生成、格式检查均未调用 LLM。\n\n## 数据边界\n\n- 培养方案来自指定文件夹，课程代码、名称、学分和建议学期直接读取原表。仅显式列出的旧课号、名称差异和学分差异作为测试变体，均在来源记录中保留原值。没有给系统添加必然能通过的内部 ID 或分类数据。\n- 通识和个性化课程的具体选课、体育项目课号及分学期考核编号为虚构；方案只规定额度或总课，不能把这些模拟课号视为学校真实开课目录。姓名、学号、教师和分数均为虚构。\n- 前两组带有模拟教务已导出的 4.0 制绩点：90 分起 4.0、85 起 3.7、82 起 3.3、78 起 3.0、75 起 2.7、72 起 2.3、68 起 2.0、64 起 1.5、60 起 1.0，未通过 0。此量表只用于测试，不声称是学校官方算法；第三组故意不提供绩点。\n- 课程未出现在成绩单中表示尚未修读，不补成零分。原文矛盾、未确认课程及学校认定问题按场景保留，不能靠调整测试数据消除。\n- 预期结果按原文件和设定的考试事件独立计算，不以网站输出倒推生成。正式毕业结论需结合原文、人工对应及学校认定。\n\n## 文件与复现\n\nTXT 三组分别使用 UTF-8 BOM、UTF-16 LE BOM、GBK；DBF 使用 GBK 字段及 dBASE III 记录。文件表头沿用教务导出格式。\n\n生成脚本：scripts/fixtures/generate.mjs（需要本机表格运行时）。格式与数值核对：node scripts/fixtures/verify.mjs。\n`, 'utf8')
