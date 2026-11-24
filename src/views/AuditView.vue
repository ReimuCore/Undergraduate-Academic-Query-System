<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CURRENT_ACADEMIC_YEAR, auditCourseRecords, calculateAcademicAudit, descendantRecords } from '@/services/academicAudit'
import type { AuditCourseRecord, AuditStudyStatus } from '@/services/academicAudit'
import { useAcademicStore } from '@/stores/academic'
import type { AttemptInput, PlanCourse } from '@/types'
import { formatAcademicTerm } from '@/utils/format'

const store = useAcademicStore()
const route = useRoute()
const search = ref('')
const filter = ref<'backlog' | 'failed' | 'not_taken' | 'studying'>('backlog')
const openYears = ref<string[]>([])
const conditionsOpen = ref(false)
const feedback = ref('')
const editError = ref('')
const editingId = ref('')
const editStatus = ref<'graded' | 'studying' | 'not_taken'>('graded')
const editScore = ref('')
const infoTitle = ref('计算口径')
const infoMode = ref<'method' | 'quota'>('method')
const quotaId = ref('')
const infoDialog = ref<HTMLDialogElement | null>(null)
const editorDialog = ref<HTMLDialogElement | null>(null)

const audit = computed(() => {
  const plan = store.selectedPlan
  if (!plan) return null
  return calculateAcademicAudit(plan, store.attempts)
})

const records = computed(() => {
  const plan = store.selectedPlan
  if (!plan) return []
  return auditCourseRecords(plan, store.attempts)
})

const counts = computed(() => {
  const backlog = audit.value?.backlog ?? []
  return {
    backlog: backlog.length,
    failed: backlog.filter((row) => row.studyStatus === 'failed').length,
    not_taken: backlog.filter((row) => row.studyStatus === 'not_taken').length,
    studying: audit.value?.studying.length ?? 0,
  }
})

const visibleRows = computed(() => {
  const current = audit.value
  if (!current) return []
  const pool = filter.value === 'studying' ? current.studying : current.backlog
  const keyword = search.value.trim().toLowerCase()
  return pool.filter((row) => {
    const statusMatches = filter.value === 'backlog' || filter.value === 'studying' || row.studyStatus === filter.value
    const text = `${row.courseName} ${row.courseCode}`.toLowerCase()
    return statusMatches && (!keyword || text.includes(keyword))
  })
})

const yearGroups = computed(() => {
  const years = [...new Set(visibleRows.value.map((row) => row.suggestedAcademicYear).filter((year) => year != null))].sort()
  return years.map((year) => {
    const rows = visibleRows.value.filter((row) => row.suggestedAcademicYear === year)
    return { year, rows, credits: rows.reduce((total, row) => total + row.credits, 0) }
  })
})

const pendingQuotas = computed(() => (audit.value?.quotas ?? []).filter((unit) => unit.missing > 0))
const quotaCourses = computed(() => {
  const plan = store.selectedPlan
  if (!plan || !quotaId.value) return []
  return descendantRecords(plan, store.attempts, quotaId.value)
})
const editing = computed(() => records.value.find((row) => row.id === editingId.value) ?? null)
const gradWidth = computed(() => {
  const required = audit.value?.graduation.required ?? 0
  const earned = audit.value?.graduation.earned ?? 0
  return required ? Math.min(100, (earned / required) * 100) : 0
})
const methodItems = computed(() => {
  const current = audit.value
  if (!current) return []
  const mandatory = current.units.filter((unit) => unit.kind === 'mandatory').reduce((total, unit) => total + unit.target, 0)
  const quota = current.quotas.reduce((total, unit) => total + unit.target, 0)
  const ratio = current.stage.ratio == null ? '，暂无可计算比例。' : ` = ${current.stage.ratio.toFixed(1)}%。超过目标按100%显示。`
  return [
    `当前学年为${current.currentAcademicYear}，仅比较此学年以前的原始建议学年，不含当前学年。`,
    `已知阶段目标：必修${formatCredit(mandatory)}学分 + 选修额度${formatCredit(quota)}学分 = ${formatCredit(current.stage.target)}学分。`,
    `总量进度：当前已获总学分${formatCredit(current.stage.earned)} ÷ 阶段目标${formatCredit(current.stage.target)}${ratio}`,
    '这是总量比较。其他类别超额学分可能提高比例，必修未完成与分类条件仍单独列出，转绿也不代表毕业条件全部满足。',
    '选修阶段额度暂按“已到建议学年的课程池学分与本组要求取较小值”估算；方向二选一只计一次。',
    '95%及以上绿色、60%及以下深红，中间连续变色。这两个阈值是进度提示，不是学校规定。',
    '通识、个性化等要求缺少建议学年，未擅自补齐时间。课堂教学父子要求另有8学分差异，也未虚构其学年。',
    '未修和在修不计已获学分；低于60分不计通过。文字成绩沿源修读状态处理，不擅自换算分数。',
    '姓名、入学年级与方案适用关系含演示设定。此页按原始建议学年比较，不据此推断真实在读年级。',
  ]
})

watch(() => yearGroups.value.map((group) => group.year).join('|'), (key) => {
  const years = key ? key.split('|') : []
  const first = years[0]
  if (first && !years.some((year) => openYears.value.includes(year))) openYears.value = [...openYears.value, first]
}, { immediate: true })

watch(() => route.query.category, (category) => {
  if (typeof category === 'string' && category) revealConditions()
}, { immediate: true })

function formatCredit(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—'
  return String(Math.round(value * 100) / 100)
}

function displayYear(value: string) {
  return value.replace('-', '–')
}

function statusText(status: AuditStudyStatus) {
  if (status === 'passed') return '已通过'
  if (status === 'failed') return '未通过'
  if (status === 'studying') return '在修'
  return '未修'
}

function badgeClass(status: AuditStudyStatus) {
  if (status === 'passed') return 'au-passed'
  if (status === 'failed') return 'au-failed'
  if (status === 'studying') return 'au-studying'
  return ''
}

function gradeText(row: AuditCourseRecord) {
  if (row.studyStatus !== 'failed' && row.studyStatus !== 'passed') return ''
  if (row.maximumGrade == null) return ''
  return typeof row.maximumGrade === 'number' ? `${row.maximumGrade}分` : String(row.maximumGrade)
}

function yearOpen(year: string) {
  return openYears.value.includes(year)
}

function toggleYear(year: string) {
  openYears.value = yearOpen(year) ? openYears.value.filter((item) => item !== year) : [...openYears.value, year]
}

function revealConditions() {
  conditionsOpen.value = true
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  void nextTick(() => {
    document.getElementById('au-conditions-toggle')?.scrollIntoView({ behavior: motion ? 'instant' : 'smooth', block: 'nearest' })
  })
}

function showDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  if (dialog.open) dialog.close()
  dialog.showModal()
}

function openMethod() {
  infoMode.value = 'method'
  infoTitle.value = '阶段进度的计算口径'
  showDialog(infoDialog.value)
}

function openQuota(id: string, name: string) {
  quotaId.value = id
  infoMode.value = 'quota'
  infoTitle.value = `${name} · 备选课程`
  showDialog(infoDialog.value)
}

function openEditor(id: string) {
  const row = records.value.find((item) => item.id === id)
  if (!row) return
  editingId.value = id
  editStatus.value = row.studyStatus === 'passed' || row.studyStatus === 'failed' ? 'graded' : row.studyStatus
  editScore.value = typeof row.maximumGrade === 'number' ? String(row.maximumGrade) : ''
  editError.value = ''
  if (infoDialog.value?.open) infoDialog.value.close()
  void nextTick(() => showDialog(editorDialog.value))
}

function closeIfBackdrop(event: MouseEvent) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLDialogElement) || event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
  if (outside) dialog.close()
}

function parseSuggested(value: string | null | undefined) {
  const match = /^(\d{4}-\d{4}) 第(\d+)学期$/.exec(value ?? '')
  if (!match) return { year: null, semester: null }
  return { year: match[1] ?? null, semester: Number(match[2]) }
}

function buildInput(course: PlanCourse, status: 'graded' | 'studying', score: number): AttemptInput {
  const existing = store.attempts.find((item) => item.id === course.id) ?? [...store.attempts].reverse().find((item) => item.courseCode === course.code)
  const parsed = parseSuggested(course.suggestedSemester)
  const passed = status === 'graded' && score >= 60
  return {
    courseCode: course.code,
    courseName: course.name,
    originalCredits: course.credits,
    semester: existing?.semester || formatAcademicTerm(parsed.year, parsed.semester) || '时间待核实',
    gradeDisplay: status === 'graded' ? String(score) : '',
    outcome: status === 'graded' ? (passed ? 'passed' : 'failed') : 'in_progress',
    recognitionStatus: existing?.recognitionStatus ?? 'unspecified',
    recognizedCourseId: existing?.recognizedCourseId ?? null,
    recognizedCredits: existing?.recognizedCredits ?? 0,
    reason: existing?.reason ?? '',
    source: existing?.source || '学业情况查询',
    categoryId: course.categoryId,
    maximumGrade: status === 'graded' ? score : null,
    grade: status === 'graded' ? score : null,
    makeupGrade: existing?.makeupGrade ?? null,
    retakeGrade: existing?.retakeGrade ?? null,
    gradePoint: existing?.gradePoint ?? null,
    gradeAcademicYear: existing?.gradeAcademicYear ?? null,
    gradeSemester: existing?.gradeSemester ?? null,
    suggestedAcademicYear: existing?.suggestedAcademicYear ?? parsed.year,
    suggestedSemester: existing?.suggestedSemester ?? parsed.semester,
    sourceCourseCategory: existing?.sourceCourseCategory ?? course.sourceCourseCategory ?? null,
    courseNature: existing?.courseNature ?? course.courseNatureLabel ?? null,
    studyStatusSource: status === 'graded' ? (passed ? '已修' : '未过') : '在修',
    requirementGroupPath: [...(existing?.requirementGroupPath ?? [])],
  }
}

async function saveEditor() {
  const plan = store.selectedPlan
  const row = editing.value
  const course = plan?.courses.find((item) => item.id === row?.id)
  if (!plan || !row || !course) return
  try {
    if (editStatus.value === 'not_taken') {
      await store.markCourseNotTaken(course.code)
    } else {
      const raw = String(editScore.value ?? '').trim()
      const score = Number(raw)
      if (editStatus.value === 'graded' && (!raw || !Number.isFinite(score) || score < 0 || score > 100)) {
        editError.value = '请填写0–100之间的最终成绩。'
        return
      }
      const existing = store.attempts.find((item) => item.id === course.id) ?? [...store.attempts].reverse().find((item) => item.courseCode === course.code)
      const input = JSON.parse(JSON.stringify(buildInput(course, editStatus.value, score))) as AttemptInput
      await store.saveAttempt(input, existing?.id)
    }
    feedback.value = `${course.name}记录已更新，进度与清单已同步重算。`
    editorDialog.value?.close()
  } catch (error) {
    editError.value = error instanceof Error ? error.message : '记录没有保存'
  }
}

function csvCell(value: unknown) {
  let text = value == null ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function exportReport() {
  const current = audit.value
  if (!current) return
  const rows = [
    ['学业进度参考报告'],
    ['当前学年', current.currentAcademicYear],
    ['阶段目标（已知部分估算）', current.stage.target],
    ['当前已获总学分', current.stage.earned],
    ['阶段总量进度', current.stage.ratio == null ? '暂无目标' : `${current.stage.ratio.toFixed(1)}%`],
    ['毕业总学分', `${current.graduation.earned}/${current.graduation.required}`],
    [],
    ['往年建议修读的必修课程', '课程代码', '学分', '建议学年', '当前记录', '最终成绩'],
    ...current.backlog.concat(current.studying).map((row) => [row.courseName, row.courseCode, row.credits, row.suggestedAcademicYear, statusText(row.studyStatus), row.maximumGrade ?? '']),
  ]
  const content = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
  const blob = new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'academic-progress-report.csv'
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div v-if="store.personalMode" class="au-main">
    <div class="au-heading">
      <div><h1>毕业审核</h1><p class="au-subtitle">{{ store.student?.name }} · 个人文件本机试算</p></div>
      <button type="button" class="au-button" @click="store.exportReport">导出报告</button>
    </div>
    <div class="au-graduation">
      <p>已获学分 / 毕业总学分</p>
      <div class="au-grad-value">{{ store.report?.summary.recognizedCredits ?? 0 }} <span>/ {{ store.report?.summary.requiredCredits ?? 0 }}</span></div>
      <p>总学分差额 {{ Math.max(0, (store.report?.summary.requiredCredits ?? 0) - (store.report?.summary.recognizedCredits ?? 0)) }} 学分；仍须逐项满足分类与必修要求。</p>
    </div>
    <section class="au-section">
      <h2>毕业分类要求</h2>
      <div v-for="item in store.report?.categoryProgress.filter((row) => row.countsTowardTotal)" :key="item.categoryId" class="au-quota-list">
        {{ item.name }}：{{ item.recognizedCredits }} / {{ item.requiredCredits }} 学分，{{ item.status === 'met' ? '已满足' : '还差 ' + Math.max(0, (item.requiredCredits ?? 0) - item.recognizedCredits) + ' 学分' }}
      </div>
    </section>
    <section class="au-section">
      <h2>必修与课程对应</h2>
      <p>未确认完成的必修课程 {{ store.report?.ruleResults.filter((row) => row.ruleType === 'required_courses' && row.status !== 'met').length ?? 0 }} 门；课程对应待核实 {{ new Set(store.attempts.filter((row) => row.recognitionStatus === 'pending').map((row) => row.courseCode)).size }} 门。</p>
      <p>课程抵认及通识选修细则仍需人工核对，结果不等同于学校正式审核。</p>
      <router-link to="/personal">返回个人学业分析核对课程</router-link>
    </section>
  </div>
  <div
    v-else-if="audit"
    id="academic-audit-live"
    :style="{ '--au-current-risk': audit.stage.risk.color }"
  >
    <main class="au-main">
      <div class="au-heading">
        <div>
          <h1>毕业审核</h1>
          <p class="au-subtitle">跟踪当前学业进度，成绩与方案变化后自动更新</p>
        </div>
        <div class="au-actions">
          <button type="button" class="au-button" @click="openMethod">计算口径</button>
          <button type="button" class="au-button" @click="exportReport">导出报告</button>
        </div>
      </div>
      <div class="au-context">
        <span>当前学年 {{ displayYear(CURRENT_ACADEMIC_YEAR) }} · 统计往年建议修读目标</span>
        <span class="au-live">已自动计算</span>
      </div>
      <section class="au-hero" aria-label="阶段学分进度与毕业总学分">
        <div class="au-stage">
          <div class="au-small-heading">阶段学分进度<span class="au-estimate">估算</span></div>
          <div class="au-risk-number">
            <div class="au-percent">{{ audit.stage.ratio == null ? '—' : audit.stage.ratio.toFixed(1) }}<span>%</span></div>
            <span class="au-risk-badge">{{ audit.stage.risk.label }}</span>
          </div>
          <div class="au-stage-stats">
            <div class="au-stage-stat"><p>往年建议目标</p><strong>{{ formatCredit(audit.stage.target) }}</strong><span>学分</span></div>
            <div class="au-stage-stat"><p>当前已获总学分</p><strong>{{ formatCredit(audit.stage.earned) }}</strong><span>学分</span></div>
            <div class="au-stage-stat"><p>阶段总量差额</p><strong>{{ formatCredit(audit.stage.missing) }}</strong><span>学分</span></div>
          </div>
          <p class="au-stage-note">部分要求缺少建议学年，阶段目标按已知部分估算。</p>
        </div>
        <div class="au-graduation">
          <p class="au-small-heading">毕业总学分</p>
          <div class="au-grad-value">{{ formatCredit(audit.graduation.earned) }} <span>/ {{ formatCredit(audit.graduation.required) }}</span></div>
          <div
            class="au-grad-track"
            role="progressbar"
            aria-label="毕业总学分完成情况"
            aria-valuemin="0"
            :aria-valuemax="audit.graduation.required"
            :aria-valuenow="Math.min(audit.graduation.earned, audit.graduation.required)"
          >
            <div class="au-grad-fill" :style="{ width: `${gradWidth}%` }"></div>
          </div>
          <p class="au-grad-caption">距离总学分要求还差 <strong>{{ formatCredit(audit.graduation.missing) }}</strong> 学分</p>
          <p class="au-grad-note">总量进度转绿后，仍需完成具体课程与分类条件。</p>
          <button type="button" class="au-link" @click="revealConditions">查看毕业分类要求</button>
        </div>
      </section>

      <section class="au-box" aria-labelledby="au-backlog-title">
        <div class="au-section-head">
          <div>
            <h2 id="au-backlog-title">往年必修待完成</h2>
            <p class="au-section-note">
              <strong>{{ audit.backlog.length }}门 · {{ formatCredit(audit.breakdown.backlogCredits) }}学分</strong>
              未通过或未修<template v-if="audit.studying.length">，另有{{ audit.studying.length }}门在修</template>
            </p>
          </div>
          <input v-model="search" class="au-search" type="search" aria-label="搜索往年待完成课程名称或代码" placeholder="搜索课程或代码">
        </div>
        <div class="au-filters" role="group" aria-label="筛选往年课程状态">
          <button type="button" class="au-filter" :aria-pressed="filter === 'backlog'" @click="filter = 'backlog'">待完成<span>{{ counts.backlog }}</span></button>
          <button type="button" class="au-filter" :aria-pressed="filter === 'failed'" @click="filter = 'failed'">未通过<span>{{ counts.failed }}</span></button>
          <button type="button" class="au-filter" :aria-pressed="filter === 'not_taken'" @click="filter = 'not_taken'">未修<span>{{ counts.not_taken }}</span></button>
          <button type="button" class="au-filter" :aria-pressed="filter === 'studying'" @click="filter = 'studying'">在修<span>{{ counts.studying }}</span></button>
        </div>
        <div>
          <p v-if="yearGroups.length === 0" class="au-empty">
            {{ search.trim() ? '没有匹配的课程。' : filter === 'studying' ? '往年必修目前没有在修记录。' : '当前筛选下没有往年待完成课程。' }}
          </p>
          <section v-for="group in yearGroups" :key="group.year" class="au-year">
            <button
              type="button"
              class="au-year-toggle"
              :aria-expanded="yearOpen(group.year)"
              :aria-controls="`au-year-panel-${group.year}`"
              @click="toggleYear(group.year)"
            >
              <span class="au-year-name">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>
                {{ displayYear(group.year) }}学年
              </span>
              <span class="au-year-count">{{ group.rows.length }}门 · {{ formatCredit(group.credits) }}学分</span>
            </button>
            <div :id="`au-year-panel-${group.year}`" class="au-year-panel" :data-open="yearOpen(group.year)" :inert="yearOpen(group.year) ? undefined : true">
              <div class="au-year-clip">
                <table class="au-table" :aria-label="`${group.year}学年往年必修课程`">
                  <colgroup><col><col><col><col></colgroup>
                  <thead><tr><th scope="col">课程</th><th scope="col">学分</th><th scope="col">当前记录</th><th scope="col">操作</th></tr></thead>
                  <tbody>
                    <tr v-for="row in group.rows" :key="row.id">
                      <td class="au-course-cell">
                        <div class="au-course-name">{{ row.courseName }}</div>
                        <div class="au-course-meta">{{ row.courseCode }} · 建议第{{ row.suggestedSemester || '—' }}学期<span class="au-mobile-credit"> · {{ formatCredit(row.credits) }}学分</span></div>
                      </td>
                      <td class="au-credit-cell">{{ formatCredit(row.credits) }}</td>
                      <td class="au-record-cell">
                        <span class="au-badge" :class="badgeClass(row.studyStatus)">{{ statusText(row.studyStatus) }}</span>
                        <span v-if="gradeText(row)" class="au-grade">{{ gradeText(row) }}</span>
                      </td>
                      <td class="au-action-cell"><button type="button" class="au-link" @click="openEditor(row.id)">更新成绩</button></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      </section>

      <section class="au-box" aria-labelledby="au-quota-title">
        <div class="au-section-head">
          <div>
            <h2 id="au-quota-title">选修额度</h2>
            <p class="au-section-note">
              {{ pendingQuotas.length ? `按分组补足，当前阶段待修${formatCredit(audit.breakdown.quotaMissing)}学分；无需修完整个选修池` : '已知阶段选修额度已满足。' }}
            </p>
          </div>
        </div>
        <div class="au-quota-list">
          <div v-for="unit in pendingQuotas" :key="unit.id" class="au-quota-row">
            <div class="au-quota-title">
              {{ unit.name }}
              <small>{{ unit.kind === 'alternative' ? '两个方向任选其一，额度只计一次' : '按本组额度选修' }}</small>
            </div>
            <div class="au-quota-values">已获 {{ formatCredit(unit.earned) }} / {{ formatCredit(unit.target) }}<br>待修 <strong>{{ formatCredit(unit.missing) }}学分</strong></div>
            <button type="button" class="au-link" @click="openQuota(unit.id, unit.name)">查看课程</button>
          </div>
        </div>
      </section>

      <section class="au-box" aria-label="毕业分类要求">
        <button id="au-conditions-toggle" type="button" class="au-classification-toggle" :aria-expanded="conditionsOpen" aria-controls="au-conditions" @click="conditionsOpen = !conditionsOpen">
          <span>毕业分类要求</span>
          <span>{{ conditionsOpen ? '收起' : '展开查看' }}</span>
        </button>
        <div id="au-conditions" class="au-conditions" :data-open="conditionsOpen" :inert="conditionsOpen ? undefined : true">
          <div class="au-condition-clip">
            <div v-for="item in audit.graduation.classifications" :key="item.id" class="au-condition-row">
              <span>{{ item.name }}</span>
              <span class="au-condition-ratio">{{ formatCredit(item.earned) }} / {{ formatCredit(item.required) }}学分</span>
              <span class="au-condition-status" :class="{ 'is-met': item.met }">{{ item.note }}</span>
            </div>
          </div>
        </div>
      </section>
      <p v-show="feedback" class="au-feedback" role="status">{{ feedback }}</p>
      <p class="au-footer">当前学年不列入往年待完成清单；预警颜色用于提示进度，具体毕业条件分别检查。</p>
    </main>

    <dialog ref="infoDialog" class="au-dialog" aria-labelledby="au-info-title" @click="closeIfBackdrop">
      <div class="au-dialog-head">
        <h2 id="au-info-title">{{ infoTitle }}</h2>
        <button type="button" class="au-close" @click="infoDialog?.close()">关闭</button>
      </div>
      <div class="au-dialog-body">
        <ul v-if="infoMode === 'method'">
          <li v-for="item in methodItems" :key="item">{{ item }}</li>
        </ul>
        <template v-else>
          <p>按分组额度选修，不要求把以下课程全部修完。</p>
          <ul class="au-modal-courses">
            <li v-for="row in quotaCourses" :key="row.id">
              <span>{{ row.courseName }}<small class="au-course-meta">{{ row.courseCode }} · {{ formatCredit(row.credits) }}学分 · {{ statusText(row.studyStatus) }}</small></span>
              <button type="button" class="au-link" @click="openEditor(row.id)">更新成绩</button>
            </li>
          </ul>
        </template>
      </div>
      <div class="au-dialog-footer"><button type="button" class="au-button" @click="infoDialog?.close()">完成</button></div>
    </dialog>

    <dialog ref="editorDialog" class="au-dialog" aria-labelledby="au-editor-title" @click="closeIfBackdrop">
      <form @submit.prevent="saveEditor">
        <div class="au-dialog-head">
          <h2 id="au-editor-title">更新课程记录</h2>
          <button type="button" class="au-close" @click="editorDialog?.close()">关闭</button>
        </div>
        <div class="au-dialog-body">
          <p v-if="editing">{{ editing.courseName }} · {{ editing.courseCode }} · {{ formatCredit(editing.credits) }}学分</p>
          <div class="au-editor-grid">
            <label>当前记录
              <select v-model="editStatus" class="au-input">
                <option value="graded">已出成绩</option>
                <option value="studying">在修</option>
                <option value="not_taken">未修</option>
              </select>
            </label>
            <label>最终成绩
              <input v-model="editScore" class="au-input" type="number" min="0" max="100" step="0.1" :disabled="editStatus !== 'graded'" :required="editStatus === 'graded'">
            </label>
          </div>
          <p v-show="editError" class="au-error" role="alert">{{ editError }}</p>
        </div>
        <div class="au-dialog-footer">
          <button type="button" class="au-button" @click="editorDialog?.close()">取消</button>
          <button type="submit" class="au-button au-primary">保存记录</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
