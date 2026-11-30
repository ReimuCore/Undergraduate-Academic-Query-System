export function suggestedTerm(value: string | null, enrollment: number | null) {
  if (!value) return ''
  if (/^20\d{2}-20\d{2} 第[123]学期$/.test(value)) return value
  if (enrollment == null) return value
  const text = value.replace(/\s/g, '')
  const chinese = /^([一二三四五])([12])$/.exec(text)
  const semester = chinese ? '一二三四五'.indexOf(chinese[1]!) * 2 + Number(chinese[2]) : /^第?([1-8])(?:学期)?$/.exec(text)?.[1]
  if (semester == null) return value
  const index = Number(semester) - 1, year = enrollment + Math.floor(index / 2)
  return year + '-' + (year + 1) + ' 第' + (index % 2 + 1) + '学期'
}
