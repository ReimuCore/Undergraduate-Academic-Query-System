import type { CourseAttempt } from '@/types'
import type { TranscriptCourse } from '../transcript'

const key = (value: string) => value.normalize('NFKC').replace(/[\s()（）【】\[\]·•:：_—-]/g, '').toLowerCase()
const numbers = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const romans = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']
const sports = '跆拳道|篮球|健美操|健体|羽毛球|足球|排球|乒乓球|网球|游泳|武术|太极拳|太极|瑜伽|健身健美|健身|体适能|田径|有氧操|形体|体育舞蹈|健身气功|八段锦|散打|拳击|柔道|击剑|攀岩|定向越野|轮滑|飞盘|跳绳|毽球|柔力球'
const stage = '(?:初级|中级|高级|基础|提高|进阶|专项|选项)'
const practicalName = new RegExp('^(?:(?:大学|公共)?体育)?(?:' + stage + ')?(?:' + sports + ')(?:' + stage + '|[一二三四五六七八九十0-9ivx]+)?$')

/** 只接受通用体育课和明确的运动项目，不用“包含运动名称”判断理论或鉴赏课。 */
export function isPhysicalEducationCourse(row: CourseAttempt) {
  const category = row.sourceCourseCategory ?? row.transcriptFields?.['课程类别'] ?? ''
  if (/通识.*选修|公选|个性化/.test(category) || row.courseNature === '公选') return false
  const name = key(row.courseName)
  return /^(?:大学|公共)?体育(?:与健康|保健|课)?$/.test(name) || practicalName.test(name)
}

function sequence(name: string) {
  const match = /^(?:大学|公共)?体育(?:与健康)?(?:课)?([一二三四五六七八九十0-9ivx]+)$/.exec(key(name))
  if (!match) return null
  const value = match[1]!
  const index = numbers.indexOf(value) + 1 || romans.indexOf(value) + 1 || Number(value)
  return Number.isInteger(index) && index > 0 ? index : null
}

function term(row: CourseAttempt) {
  const year = /^(20\d{2})-(20\d{2})$/.exec(row.gradeAcademicYear ?? '')
  return year && Number(year[2]) === Number(year[1]) + 1 && [1, 2, 3].includes(row.gradeSemester ?? 0)
    ? Number(year[1]) * 10 + row.gradeSemester! : null
}

function apply(rows: CourseAttempt[], course: TranscriptCourse | null, reason: string) {
  for (const row of rows) {
    row.recognizedCourseId = course?.id ?? null
    row.categoryId = course?.categoryId ?? ''
    row.recognizedCredits = course && row.outcome === 'passed' ? row.originalCredits : 0
    row.recognitionStatus = !course ? 'pending' : row.outcome === 'passed' ? 'recognized' : 'unspecified'
    row.transcriptMatch = course ? 'physical_education' : 'review'
    row.codeMismatchPending = false
    row.nameMismatchPending = false
    row.candidateCourseIds = course ? [course.id] : []
    row.classificationReview = course ? null : reason
    row.reason = reason
    row.transcriptNotes = [reason]
  }
}

/** 按原课号保留全部考试；按首次正常修读时间分配体育序号，独立于模型和文件行序。 */
export function matchPhysicalEducation(attempts: CourseAttempt[], courses: TranscriptCourse[]) {
  const catalog = courses.filter(course => !course.importedExtra)
  const numbered = new Map<number, TranscriptCourse[]>()
  for (const course of catalog) {
    const order = sequence(course.name)
    if (order == null || course.courseType === 'elective') continue
    const list = numbered.get(order) ?? []; list.push(course); numbered.set(order, list)
  }
  // 从体育（一）开始，仅使用连续且唯一的方案条目，不跳过缺失或歧义序号。
  const targets: TranscriptCourse[] = []
  for (let order = 1; numbered.get(order)?.length === 1; order++) targets.push(numbered.get(order)![0]!)
  if (!targets.length) {
    for (const row of attempts) if (row.recognitionStatus !== 'excluded' && row.transcriptMatch === 'physical_education') {
      apply([row], null, '当前方案没有从体育（一）开始的唯一连续序列，体育对应待核对')
    }
    return
  }
  const targetIds = new Set(targets.map(course => course.id))
  const groups = new Map<string, CourseAttempt[]>()
  for (const row of attempts) {
    if (row.recognitionStatus === 'excluded') continue
    const code = row.courseCode.trim().toUpperCase()
    if (!code) continue
    const list = groups.get(code) ?? []; list.push(row); groups.set(code, list)
  }
  // 自动体育对应每次按完整成绩重新计算，人工对应及明确的课号/同名对应保持优先。
  for (const rows of groups.values()) for (const row of rows) if (row.transcriptMatch === 'physical_education') {
    apply([row], null, '体育自动对应需按当前方案重新核对')
  }
  const used = new Set(attempts.filter(row => row.recognitionStatus !== 'excluded' && row.recognizedCourseId).map(row => row.recognizedCourseId!))
  // 即使明确课号的记录因学分不一致待核对，也先保留该方案位置。
  for (const row of attempts) if (row.recognitionStatus !== 'excluded' && row.transcriptMatch !== 'physical_education') {
    for (const course of targets) if (course.code?.trim().toUpperCase() === row.courseCode.trim().toUpperCase()) used.add(course.id)
  }
  const pending: { rows: CourseAttempt[]; time: number | null }[] = []
  for (const rows of groups.values()) {
    if (rows.some(row => row.transcriptMatch === 'manual' || catalog.some(course => course.id === row.recognizedCourseId) && !row.nameMismatchPending || row.codeMismatchPending)) continue
    if (!rows.every(isPhysicalEducationCourse)) continue
    const sameCode = catalog.filter(course => course.code?.trim().toUpperCase() === rows[0]!.courseCode.trim().toUpperCase())
    if (sameCode.length) {
      const course = sameCode.length === 1 ? sameCode[0]! : null
      if (course && targetIds.has(course.id) && course.creditsKnown !== false && course.credits != null && rows.every(row => Math.abs(row.originalCredits - course.credits!) < 0.001)) {
        apply(rows, course, '体育项目按相同课号对应：' + rows[0]!.courseName + ' → ' + course.name)
        used.add(course.id)
      }
      continue
    }
    const initial = rows.filter(row => !/补考|重修|重考/.test(row.examType ?? row.studyStatusSource ?? ''))
    const times = initial.map(term)
    pending.push({ rows, time: !times.length || times.some(time => time == null) ? null : Math.min(...times as number[]) })
  }
  // 未知原修读时间会影响所有无明确序号的先后关系，不使用文件行号猜测。
  if (pending.some(group => group.time == null)) {
    for (const group of pending) apply(group.rows, null, '体育课程缺少明确的首次修读学期，序号对应待核对')
    return
  }
  pending.sort((left, right) => left.time! - right.time!)
  let ambiguous = false
  for (let index = 0; index < pending.length; index++) {
    const group = pending[index]!
    ambiguous ||= pending[index - 1]?.time === group.time || pending[index + 1]?.time === group.time
    if (ambiguous) { apply(group.rows, null, '同学期存在多门体育课程，后续序号对应待核对'); continue }
    const course = targets.find(course => !used.has(course.id))
    if (!course) { apply(group.rows, null, '体育课程数量超出当前方案的体育序列，保留待核对'); continue }
    // 对应位置按修读顺序保留，学分异常不让下一门课前移顶替。
    used.add(course.id)
    if (course.creditsKnown === false || course.credits == null || group.rows.some(row => Math.abs(row.originalCredits - course.credits!) >= 0.001)) {
      apply(group.rows, null, '体育课程与' + course.name + '的学分不一致或方案学分不明，待核对')
      continue
    }
    apply(group.rows, course, '体育项目按首次修读学期依次对应：' + group.rows[0]!.courseName + ' → ' + course.name)
  }
}
