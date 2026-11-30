import type { AppState } from '@/types'
import { displayProvided, formatMeasure, formatNow, planVersionLabel, ruleStatusLabel } from '@/utils/format'
import { calculateAudit } from './auditCalculator'
import { updateState } from './repository'
import { wait } from './wait'
import { isImportedPlan } from './imports/personalState'


export async function runAudit() {
  await wait(700)
  return updateState((state) => {
    const plan = state.plans.find((item) => item.id === state.student.selectedPlanId)
    if (!plan) throw new Error('还没有选择培养方案')
    if (!state.attempts.length) throw new Error('请先导入成绩单')
    if (plan.status !== 'confirmed') throw new Error('只能对已确认的培养方案执行审核')
    if (isImportedPlan(plan)) return // 保存个人档案时会重算。
    state.report = calculateAudit({
      student: state.student,
      attempts: state.attempts,
      plan,
      recordsVersion: state.recordsVersion,
      generatedAt: formatNow(),
    })
  })
}

export function buildExportText(state: AppState) {
  const report = state.report
  if (!report) throw new Error('尚无审核结果，不能导出报告')
  const plan = state.plans.find((item) => item.id === report.planId)
  const stale = report.stale
    || report.recordsVersion !== state.recordsVersion
    || report.planId !== state.student.selectedPlanId
  const lines = [
    '本科生学业规划与毕业条件模拟审核报告',
    report.summary.basis === 'local_simulation' ? '【本地试算】' : '【源页面快照】',
    `学生：${state.student.name}`,
    `学号：${state.student.studentNumber}`,
    `学校：${state.student.institution}`,
    `专业：${displayProvided(state.student.major)}`,
    `入学年级：${displayProvided(state.student.enrollmentYear)}`,
    `培养方案：${report.planName}`,
    `方案版本：${planVersionLabel(report.planVersion)}`,
    `成绩数据版本：${report.recordsVersion}`,
    `成绩更新时间：${state.recordsUpdatedAt}`,
    `方案更新时间：${plan?.updatedAt ?? '未知'}`,
    `审核时间：${report.generatedAt}`,
  ]
  if (stale) {
    lines.push('【注意】成绩或方案已在本次审核后发生变化，本报告已过期，请重新执行审核。')
  }
  lines.push(
    '',
    `已获学分：${report.summary.recognizedCredits}`,
    `毕业要求学分：${report.summary.requiredCredits}`,
    `在修学分（未计入已获）：${report.summary.pendingCredits}`,
    `绩点：${report.summary.gpa == null ? '未重算' : report.summary.gpa}`,
    '',
    `同名课程待核实：${report.summary.pendingRecognitionCount} 组`,
    '',
    '一、类别学分',
  )
  for (const category of report.categoryProgress) {
    if (category.showCreditValues === false || category.requiredCredits == null) continue
    const required = `${category.requiredCredits} 学分`
    lines.push(`- ${category.name}：已获 ${category.recognizedCredits} 学分 / 要求 ${required}，在修未计入 ${category.pendingCredits} 学分，${ruleStatusLabel(category.status)}。${category.statusReason}`)
  }
  lines.push('', '二、规则明细')
  for (const rule of report.ruleResults) {
    lines.push(`- [${ruleStatusLabel(rule.status)}] ${rule.categoryName} / ${rule.name}`)
    lines.push(`  条件：${formatMeasure(rule.requiredValue, rule.unit)}；当前：${formatMeasure(rule.actualValue, rule.unit)}；缺口：${formatMeasure(rule.gapValue, rule.unit)}`)
    lines.push(`  说明：${rule.explanation}`)
    if (rule.courseChecks.length > 0) {
      for (const course of rule.courseChecks) {
        const stateLabel = course.state === 'completed' ? '已完成' : course.state === 'pending' ? '待确认' : '未完成'
        lines.push(`  · ${course.code} ${course.name}：${stateLabel}，${course.detail}`)
      }
    }
    const source = plan?.sources.find((item) => item.id === rule.sourceId)
    if (source) {
      lines.push(`  依据（示例）：${source.fileName} / ${source.location}`)
      lines.push(`  摘录：${source.excerpt}`)
    }
  }
  lines.push('', '三、风险与待核实事项')
  if (report.risks.length === 0) lines.push('当前没有由审核结果生成的风险。')
  for (const risk of report.risks) {
    lines.push(`- ${risk.title}`)
    lines.push(`  原因：${risk.reason}`)
    lines.push(`  涉及：${risk.relatedLabel}`)
    lines.push(`  建议：${risk.suggestion}`)
  }
  lines.push(
    '',
    '四、说明',
    '正式毕业资格由学校审查。',
  )
  return lines.join('\n')
}
