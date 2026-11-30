import type {
  AttemptOutcome,
  CourseKind,
  MeasureUnit,
  PlanStatus,
  RecognitionStatus,
  RuleStatus,
  RuleType,
} from '@/types'

export function formatNow(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function outcomeLabel(value: AttemptOutcome) {
  const labels: Record<AttemptOutcome, string> = {
    passed: '已修',
    failed: '未过',
    in_progress: '在修',
    pending_grade: '成绩待录入',
  }
  return labels[value]
}

export function recognitionLabel(value: RecognitionStatus) {
  const labels: Record<RecognitionStatus, string> = {
    recognized: '已认定',
    pending: '待确认',
    excluded: '不计入',
    unspecified: '未单独标注',
  }
  return labels[value]
}

export function studyStatusLabel(value: string | null | undefined) {
  const labels: Record<string, string> = {
    passed: '已修',
    failed: '未过',
    not_taken: '未修',
    studying: '在修',
  }
  if (!value) return '—'
  return labels[value] ?? value
}

export function displayProvided(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') return '未提供'
  return String(value)
}

export function formatScore(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

export function formatAcademicTerm(year: string | null | undefined, semester: number | null | undefined) {
  if (!year && (semester === null || semester === undefined)) return ''
  if (year && semester != null) return `${year} 第${semester}学期`
  if (year) return year
  return `第${semester}学期`
}

export function countOrUnknown(value: number | null | undefined) {
  return value == null ? '' : String(value)
}

export function planVersionLabel(version: string | null | undefined) {
  if (!version || version === '-') return '-'
  return version.endsWith('版') ? version : `${version}版`
}

export function formatMissingTerm(value: string | null | undefined) {
  return value ? value : '时间待核实'
}

export function ruleStatusLabel(value: RuleStatus) {
  const labels: Record<RuleStatus, string> = {
    met: '已满足',
    unmet: '未满足',
    pending: '待确认',
  }
  return labels[value]
}

export function planStatusLabel(value: PlanStatus) {
  return value === 'confirmed' ? '已确认' : '草稿'
}

export function courseKindLabel(value: CourseKind) {
  return value === 'required' ? '必修' : '选修'
}

export function ruleTypeLabel(value: RuleType) {
  const labels: Record<RuleType, string> = {
    expression: '结构化规则',
    credits: '最低学分',
    required_courses: '指定必修课',
    min_courses: '最低门数',
    unsupported: '待确认规则',
  }
  return labels[value]
}

export function formatMeasure(value: number, unit: MeasureUnit) {
  if (unit === 'percent') return `${value}%`
  if (unit === 'credit') return `${value} 学分`
  if (unit === 'course') return `${value} 门`
  return '—'
}

export function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

export function queryText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function compareSemester(left: string, right: string) {
  return left.localeCompare(right)
}
