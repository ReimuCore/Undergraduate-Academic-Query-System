<script setup lang="ts">
import { attemptFieldsOf } from '@/utils/attempt'
import { useAcademicStore } from '@/stores/academic'
import type { AttemptInput, AttemptOutcome, CourseAttempt, ScoreValue } from '@/types'
import { formatAcademicTerm, formatScore, queryText, recognitionLabel } from '@/utils/format'
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { failedCourseAttempts, groupAttempts, isDeferredAttempt, summarizeCourseHistory } from '@/services/transcript'
import CourseNameNotice from '@/components/CourseNameNotice.vue'

type RecordStatus = 'passed' | 'failed' | 'studying'
type StatusFilter = 'all' | RecordStatus

const store = useAcademicStore()
const route = useRoute()

const status = ref<StatusFilter>('all')
const keyword = ref('')
const semester = ref('')
const category = ref('')
const nature = ref('')
const mappingOnly = ref(false)
const extraOpen = ref(false)
const page = ref(1)
const pageSize = ref(10)
const feedback = ref('')
const formError = ref('')
const selected = ref<CourseAttempt | null>(null)
const selectedGradeIds = computed(() => new Set(groupAttempts(store.attempts).flatMap(group => group.best && !group.comparisonPending ? [group.best.id] : [])))
const failedCourses = computed(() => failedCourseAttempts(store.attempts))
const editing = ref<CourseAttempt | null>(null)
const detailDialog = ref<HTMLDialogElement | null>(null)
const editorDialog = ref<HTMLDialogElement | null>(null)

const form = reactive({
  code: '',
  name: '',
  credits: '',
  status: 'passed' as RecordStatus,
  score: '',
  year: '',
  semester: '',
})

const statusFilters: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: '全部记录' },
  { id: 'passed', label: '已通过' },
  { id: 'failed', label: '未通过' },
  { id: 'studying', label: '在修' },
]

const statusLabels: Record<RecordStatus, string> = {
  passed: '已通过',
  failed: '未通过',
  studying: '在修',
}

const passLevels = ['及格', '优秀', '良好', '中等']

const mappingByCode = computed(() => {
  const map = new Map<string, string>()
  for (const row of store.attempts) if (row.recognitionStatus === 'pending' || row.codeMismatchPending || row.nameMismatchPending) map.set(row.courseCode, row.reason)
  return map
})

const counts = computed(() => ({
  all: store.attempts.length,
  passed: store.attempts.filter((row) => recordStatus(row) === 'passed').length,
  failed: failedCourses.value.length,
  studying: store.attempts.filter((row) => recordStatus(row) === 'studying').length,
}))

const termOptions = computed(() => {
  const keys = [...new Set(store.attempts.map((row) => termKey(row)))]
  keys.sort()
  keys.reverse()
  return keys
})

const categoryOptions = computed(() => [...new Set(store.attempts.map((row) => categoryLabel(row)))])

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  const pool = status.value === 'failed' ? failedCourses.value : store.attempts
  return pool.filter((row) => {
    if (status.value !== 'all' && recordStatus(row) !== status.value) return false
    if (text && !`${row.courseName} ${row.courseCode}`.toLowerCase().includes(text)) return false
    if (semester.value && termKey(row) !== semester.value) return false
    if (category.value && categoryLabel(row) !== category.value) return false
    if (nature.value && row.courseNature !== nature.value) return false
    if (mappingOnly.value && !mappingByCode.value.has(row.courseCode)) return false
    return true
  })
})

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)))
const currentPage = computed(() => Math.min(page.value, pageCount.value))

const pageRows = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})

const rangeText = computed(() => {
  const total = filtered.value.length
  const start = total ? (currentPage.value - 1) * pageSize.value + 1 : 0
  const end = Math.min(currentPage.value * pageSize.value, total)
  return `${start}–${end} / 共${total}${status.value === 'failed' ? '门' : '条'}`
})

const pageNumbers = computed(() => {
  const last = pageCount.value
  const current = currentPage.value
  return [...new Set([1, current - 1, current, current + 1, last])]
    .filter((number) => number >= 1 && number <= last)
    .sort((left, right) => left - right)
})

const detailFields = computed(() => {
  const row = selected.value
  if (!row) return []
  const history = summarizeCourseHistory(store.attempts.filter(item => item.recognizedCourseId && row.recognizedCourseId ? item.recognizedCourseId === row.recognizedCourseId : item.courseCode === row.courseCode))
  return [
    ['原始成绩', formatScore(row.grade)],
    ['课程最高成绩', formatScore(history.maximumGrade)],
    ['补考最高成绩', formatScore(history.makeupGrade)],
    ['重修最高成绩', formatScore(history.retakeGrade)],
    ['课程绩点', formatScore(row.gradePoint)],
    ['修读学期', termText(row)],
    ['课程类别', categoryLabel(row)],
    ['课程性质', formatScore(row.courseNature)],
    ['认定状态', recognitionLabel(row.recognitionStatus)],
    ['认定学分', row.recognitionStatus === 'recognized' ? String(row.recognizedCredits) : '—'],
    ['成绩单原类别', row.sourceCourseCategory || '-'],
    ['成绩单课程归属', row.sourceCourseGroup || '-'],
    ['审核类别路径', row.requirementGroupPath.join(' / ') || '-'],
    ['建议修读学年', row.suggestedAcademicYear || '-'],
    ['建议学期', row.suggestedSemester == null ? '-' : String(row.suggestedSemester)],
    ['考试性质', row.examType || '-'], ['学分绩点', formatScore(row.weightedGradePoint)],
    ['成绩备注', row.gradeNote || '-'], ['教学班', row.teachingClass || '-'],
  ]
})

const selectedReason = computed(() => {
  const code = selected.value?.courseCode
  return code ? mappingByCode.value.get(code) ?? '' : ''
})

watch([status, keyword, semester, category, nature, mappingOnly, pageSize], () => {
  page.value = 1
})

watch(termOptions, (options) => {
  if (semester.value && !options.includes(semester.value)) semester.value = ''
})

watch(categoryOptions, (options) => {
  if (category.value && !options.includes(category.value)) category.value = ''
})

watch(
  () => route.query.code,
  (value) => {
    const code = queryText(value)
    if (!code) return
    keyword.value = code
    const matches = store.attempts.filter((row) => row.courseCode === code)
    const found = matches.find((row) => row.recognitionStatus === 'pending')
      ?? matches.find((row) => row.outcome === 'failed')
      ?? matches[matches.length - 1]
    if (found) openDetail(found)
  },
  { immediate: true, flush: 'post' },
)

function recordStatus(row: CourseAttempt): RecordStatus {
  if (row.outcome === 'passed') return 'passed'
  if (row.outcome === 'failed') return 'failed'
  return 'studying'
}

function recordStatusText(row: CourseAttempt) {
  if (store.personalMode && row.recognitionStatus === 'excluded') return row.reason.startsWith('原成绩单标记为作废') ? '作废' : '不计入'
  if (isDeferredAttempt(row)) return '缓考'
  if (store.personalMode && row.outcome === 'pending_grade') return '成绩待确认'
  return statusLabels[recordStatus(row)]
}

function termKey(row: CourseAttempt) {
  return row.gradeAcademicYear && row.gradeSemester
    ? `${row.gradeAcademicYear}|${row.gradeSemester}`
    : 'unknown'
}

function termText(row: CourseAttempt) {
  if (termKey(row) === 'unknown') return '时间待核实'
  return `${row.gradeAcademicYear} 第${row.gradeSemester}学期`
}

function termOptionLabel(key: string) {
  if (key === 'unknown') return '时间待核实'
  const [year, term] = key.split('|')
  return `${year} 第${term}学期`
}

function categoryLabel(row: CourseAttempt) {
  if (store.personalMode && row.categoryId) return store.selectedPlan?.categories.find((item) => item.id === row.categoryId)?.name ?? row.sourceCourseCategory ?? '其他课程'
  return row.sourceCourseCategory || '其他课程'
}

function finalGrade(row: CourseAttempt): ScoreValue {
  if (isDeferredAttempt(row)) return null
  if (store.personalMode && row.outcome === 'pending_grade') return row.maximumGrade
  return recordStatus(row) === 'studying' ? null : row.maximumGrade
}

function gradeNote(row: CourseAttempt) {
  const grade = finalGrade(row)
  if (row.retakeGrade != null && row.retakeGrade === grade && row.grade !== grade) return '重修后成绩'
  if (row.makeupGrade != null && row.makeupGrade === grade && row.grade !== grade) return '补考后成绩'
  return ''
}

function toggleExtra() {
  extraOpen.value = !extraOpen.value
}

function resetFilters() {
  status.value = 'all'
  keyword.value = ''
  semester.value = ''
  category.value = ''
  nature.value = ''
  mappingOnly.value = false
}

function goPage(next: number) {
  if (next < 1 || next > pageCount.value) return
  page.value = next
}

function showPageGap(index: number) {
  const previous = pageNumbers.value[index - 1]
  const current = pageNumbers.value[index]
  return previous != null && current != null && current - previous > 1
}

function showDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  if (!dialog.open) dialog.showModal()
}

function closeDialog(dialog: HTMLDialogElement | null) {
  dialog?.close()
}

function onBackdrop(event: MouseEvent) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLDialogElement) || event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  const { clientX, clientY } = event
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) dialog.close()
}

function openDetail(row: CourseAttempt) {
  selected.value = row
  showDialog(detailDialog.value)
}

function openEditor(row: CourseAttempt | null) {
  editing.value = row
  formError.value = ''
  form.code = row?.courseCode ?? ''
  form.name = row?.courseName ?? ''
  form.credits = row ? String(row.originalCredits) : ''
  form.status = row ? recordStatus(row) : 'passed'
  form.score = row && row.maximumGrade != null ? String(row.maximumGrade) : ''
  form.year = row?.gradeAcademicYear ?? ''
  form.semester = row?.gradeSemester ? String(row.gradeSemester) : ''
  closeDialog(detailDialog.value)
  showDialog(editorDialog.value)
}

function parseScore(raw: string): ScoreValue {
  const text = raw.trim()
  if (!text) return null
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text)
  if ([...passLevels, '不及格'].includes(text)) return text
  throw new Error('成绩请填写0–100的数值或有效的等级。')
}

function outcomeOf(value: RecordStatus): AttemptOutcome {
  if (value === 'passed') return 'passed'
  if (value === 'failed') return 'failed'
  return 'in_progress'
}

function defaultCategoryId() {
  const categories = store.selectedPlan?.categories ?? []
  if (categories.some((item) => item.id === 'other_courses')) return 'other_courses'
  return categories[0]?.id ?? ''
}

function validateDraft(input: {
  courseCode: string
  courseName: string
  credits: number
  status: RecordStatus
  maximumGrade: ScoreValue
  gradeAcademicYear: string | null
  gradeSemester: number | null
}) {
  if (!input.courseCode || !input.courseName) throw new Error('请填写课程代码和课程名称。')
  if (!Number.isFinite(input.credits) || input.credits < 0 || input.credits > 30) throw new Error('请核对课程学分。')
  if (typeof input.maximumGrade === 'number' && (input.maximumGrade < 0 || input.maximumGrade > 100)) {
    throw new Error('成绩应在0–100之间。')
  }
  const score = input.maximumGrade
  if (input.status === 'passed' && (score == null || (typeof score === 'number' && score < 60) || score === '不及格')) {
    throw new Error('已通过课程需填写不低于60分的成绩或及格等级。')
  }
  if (input.status === 'failed' && ((typeof score === 'number' && score >= 60) || (typeof score === 'string' && score !== '不及格'))) {
    throw new Error('该成绩与未通过状态不一致，请核对。')
  }
  if (input.gradeAcademicYear && !/^\d{4}-\d{4}$/.test(input.gradeAcademicYear)) {
    throw new Error('成绩学年请使用2026-2027这样的格式。')
  }
  if (input.gradeSemester != null && ![1, 2, 3].includes(input.gradeSemester)) {
    throw new Error('成绩学期应为1、2或3。')
  }
}

async function saveRecord() {
  formError.value = ''
  try {
    const courseCode = form.code.trim()
    const courseName = form.name.trim()
    const credits = Number(form.credits)
    const studying = form.status === 'studying'
    const maximumGrade = studying ? null : parseScore(form.score)
    const gradeAcademicYear = form.year.trim() || null
    const gradeSemester = form.semester ? Number(form.semester) : null
    validateDraft({
      courseCode,
      courseName,
      credits,
      status: form.status,
      maximumGrade,
      gradeAcademicYear,
      gradeSemester,
    })
    const current = editing.value
    const gradeDisplay = maximumGrade == null ? '' : String(maximumGrade)
    const input: AttemptInput = {
      ...attemptFieldsOf(current),
      courseCode,
      courseName,
      originalCredits: credits,
      semester: formatAcademicTerm(gradeAcademicYear, gradeSemester),
      gradeDisplay,
      outcome: outcomeOf(form.status),
      recognitionStatus: current?.recognitionStatus ?? 'unspecified',
      recognizedCourseId: current?.recognizedCourseId ?? null,
      recognizedCredits: current?.recognitionStatus === 'recognized' ? current.recognizedCredits : 0,
      reason: current?.reason ?? '',
      source: current?.source ?? '手动录入',
      categoryId: current?.categoryId || defaultCategoryId(),
      maximumGrade,
      gradePoint: current && maximumGrade === current.maximumGrade ? current.gradePoint : null,
      grade: current ? current.grade : maximumGrade,
      gradeAcademicYear,
      gradeSemester,
    }
    await store.saveAttempt(input, current?.id)
    closeDialog(editorDialog.value)
    feedback.value = '记录已保存。'
    const index = filtered.value.findIndex((row) => row.courseCode === courseCode)
    if (index >= 0) page.value = Math.floor(index / pageSize.value) + 1
  } catch (error) {
    formError.value = error instanceof Error ? error.message : '记录没有保存。'
  }
}
</script>

<template>
  <div id="academic-records-clear">
    <div class="ar-main">
      <div class="ar-heading">
        <div>
          <h1>学业档案</h1>
        </div>
        <div class="ar-actions">
          <button type="button" class="ar-button cursor-interaction" @click="openEditor(null)">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
            新增记录
          </button>
            <button type="button" class="ar-button ar-primary cursor-interaction" @click="store.openImport()">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m17 8-5-5-5 5" /><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /></svg>
            导入成绩
          </button>
        </div>
      </div>

      <section class="ar-records" aria-label="修读记录">
        <div class="ar-statuses" role="group" aria-label="按修读状态筛选">
          <button
            v-for="item in statusFilters"
            :key="item.id"
            type="button"
            class="ar-status-filter cursor-interaction"
            :aria-pressed="status === item.id"
            @click="status = item.id"
          >
            {{ item.id === 'studying' && store.personalMode ? '在修与待确认' : item.label }}<span>{{ counts[item.id] }}</span>
          </button>
        </div>

        <div class="ar-filters">
          <label class="ar-search">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 21-4.34-4.34" /><circle cx="11" cy="11" r="8" /></svg>
            <input v-model="keyword" class="ar-input" type="search" aria-label="搜索课程名称或代码" placeholder="搜索课程名称或代码">
          </label>
          <select v-model="semester" class="ar-select cursor-interaction" aria-label="修读学期">
            <option value="">全部修读学期</option>
            <option v-for="key in termOptions" :key="key" :value="key">{{ termOptionLabel(key) }}</option>
          </select>
          <select v-model="category" class="ar-select cursor-interaction" aria-label="课程类别">
            <option value="">全部课程类别</option>
            <option v-for="name in categoryOptions" :key="name" :value="name">{{ name }}</option>
          </select>
          <button
            type="button"
            class="ar-more cursor-interaction"
            :aria-expanded="extraOpen"
            aria-controls="ar-extra"
            @click="toggleExtra"
          >
            更多筛选
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>

        <div id="ar-extra" class="ar-extra" :data-open="String(extraOpen)" :inert="extraOpen ? undefined : true">
          <div class="ar-extra-clip">
            <div class="ar-extra-content">
              <label>
                课程性质
                <select v-model="nature" class="ar-select cursor-interaction">
                  <option value="">不限</option>
                  <option>必修</option>
                  <option>选修</option>
                  <option>公选</option>
                </select>
              </label>
              <label class="cursor-interaction">
                <input v-model="mappingOnly" type="checkbox">仅看课程对应待核实
              </label>
            </div>
          </div>
        </div>

        <div class="ar-results">
          <span aria-live="polite">共 <strong>{{ filtered.length }}</strong> {{ status === 'failed' ? '门未通过课程' : '条修读记录' }}</span>
          <div class="ar-results-right">
            <button type="button" class="ar-link cursor-interaction" @click="resetFilters">重置筛选</button>
          </div>
        </div>

        <table class="ar-table" aria-label="课程成绩列表">
          <colgroup><col><col><col><col><col><col></colgroup>
          <thead>
            <tr>
              <th scope="col">课程</th>
              <th scope="col">学分</th>
              <th scope="col">修读学期</th>
              <th scope="col">最终成绩</th>
              <th scope="col">修读状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="pageRows.length === 0">
              <td class="ar-empty" colspan="6">没有匹配的记录，请调整筛选条件。</td>
            </tr>
            <tr v-for="row in pageRows" :key="row.id">
              <td class="ar-course">
                <div class="ar-course-name">{{ row.courseName }}<CourseNameNotice :course-code="row.courseCode" /></div>
                <div class="ar-course-meta">
                  <span>{{ row.courseCode }}</span>
                  <span>· {{ row.courseNature || categoryLabel(row) }}</span>
                  <span class="ar-mobile-credit">· {{ row.originalCredits }}学分</span>
                  <span v-if="mappingByCode.has(row.courseCode)" class="ar-pending">对应待核实</span>
                  <span v-if="row.transcriptMatch === 'outside_plan'" class="ar-pending">方案外</span>
                  <span v-else-if="row.transcriptMatch === 'review'" class="ar-pending">信息不一致</span>
                  <span v-if="row.sourceRecordId && (!selectedGradeIds.has(row.id) || row.recognitionStatus === 'excluded' || !['passed', 'failed'].includes(row.outcome))" class="ar-pending">汇总未采用</span>
                </div>
              </td>
              <td class="ar-credits">{{ row.originalCredits }}</td>
              <td class="ar-term">
                <template v-if="termKey(row) === 'unknown'">时间待核实</template>
                <template v-else>{{ row.gradeAcademicYear }}<small>第{{ row.gradeSemester }}学期</small></template>
              </td>
              <td class="ar-grade">
                <div class="ar-grade-value" :class="{ 'ar-grade-failed': recordStatus(row) === 'failed' }">{{ formatScore(finalGrade(row)) }}</div>
                <div v-if="gradeNote(row)" class="ar-grade-note">{{ gradeNote(row) }}</div>
              </td>
              <td class="ar-status">
                <span class="ar-badge" :class="`ar-badge-${recordStatus(row)}`">{{ recordStatusText(row) }}</span>
              </td>
              <td class="ar-row-action">
                <button type="button" class="ar-link cursor-interaction" :aria-label="`查看${row.courseName}详情`" @click="openDetail(row)">详情</button>
              </td>
            </tr>
          </tbody>
        </table>

        <div class="ar-pagination">
          <div class="ar-page-size">
            <span>{{ rangeText }}</span>
            <select v-model.number="pageSize" class="ar-select cursor-interaction" aria-label="每页显示条数">
              <option :value="10">10条/页</option>
              <option :value="20">20条/页</option>
            </select>
          </div>
          <nav class="ar-page-controls" aria-label="课程记录分页">
            <button type="button" class="ar-page cursor-interaction" aria-label="上一页" :disabled="currentPage === 1" @click="goPage(currentPage - 1)">上一页</button>
            <template v-for="(number, index) in pageNumbers" :key="number">
              <span v-if="showPageGap(index)" aria-hidden="true">…</span>
              <button
                type="button"
                class="ar-page cursor-interaction"
                :aria-current="number === currentPage ? 'page' : undefined"
                :aria-label="`第${number}页`"
                @click="goPage(number)"
              >
                {{ number }}
              </button>
            </template>
            <button type="button" class="ar-page cursor-interaction" aria-label="下一页" :disabled="currentPage === pageCount" @click="goPage(currentPage + 1)">下一页</button>
          </nav>
        </div>
      </section>

      <p class="ar-note">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
        <span>未修课程在培养方案中查看；原始成绩、补考和重修成绩见详情。</span>
      </p>
      <p class="ar-toast" role="status" :hidden="!feedback">{{ feedback }}</p>
    </div>

    <dialog ref="detailDialog" class="ar-dialog" aria-labelledby="ar-detail-title" @click="onBackdrop">
      <div class="ar-dialog-head">
        <h2 id="ar-detail-title">{{ selected?.courseName || '课程详情' }}</h2>
        <button type="button" class="ar-close cursor-interaction" @click="closeDialog(detailDialog)">关闭</button>
      </div>
      <div v-if="selected" class="ar-dialog-content">
        <div class="ar-detail-top">
          <div>
            <p>{{ selected.courseCode }} · {{ selected.originalCredits }}学分</p>
            <span class="ar-badge" :class="`ar-badge-${recordStatus(selected)}`">{{ recordStatusText(selected) }}</span>
          </div>
          <div>
            <p>最终成绩</p>
            <div class="ar-detail-score" :class="{ 'ar-grade-failed': recordStatus(selected) === 'failed' }">{{ formatScore(finalGrade(selected)) }}</div>
          </div>
        </div>
        <dl class="ar-detail-grid">
          <div v-for="field in detailFields" :key="field[0]">
            <dt>{{ field[0] }}</dt>
            <dd>{{ field[1] }}</dd>
          </div>
        </dl>
        <div v-if="selectedReason" class="ar-detail-message">课程对应待核实：{{ selectedReason }}</div>
      </div>
      <div class="ar-dialog-footer">
        <button type="button" class="ar-button cursor-interaction" @click="openEditor(selected)">编辑记录</button>
        <button type="button" class="ar-button ar-primary cursor-interaction" @click="closeDialog(detailDialog)">完成</button>
      </div>
    </dialog>

    <dialog ref="editorDialog" class="ar-dialog" aria-labelledby="ar-editor-title" @click="onBackdrop">
      <form novalidate @submit.prevent="saveRecord">
        <div class="ar-dialog-head">
          <h2 id="ar-editor-title">{{ editing ? '编辑记录' : '新增记录' }}</h2>
          <button type="button" class="ar-close cursor-interaction" @click="closeDialog(editorDialog)">关闭</button>
        </div>
        <div class="ar-dialog-content">
          <div class="ar-form-grid">
            <label>课程代码<input v-model="form.code" class="ar-input" :readonly="!!editing" required></label>
            <label>学分<input v-model="form.credits" class="ar-input" type="number" min="0" max="30" step="0.5" required></label>
            <label class="ar-form-wide">课程名称<input v-model="form.name" class="ar-input" required></label>
            <label>
              修读状态
              <select v-model="form.status" class="ar-select">
                <option value="passed">已通过</option>
                <option value="failed">未通过</option>
                <option value="studying">在修</option>
              </select>
            </label>
            <label>最终成绩<input v-model="form.score" class="ar-input" placeholder="在修可留空"></label>
            <label>成绩学年<input v-model="form.year" class="ar-input" placeholder="如 2026-2027" pattern="[0-9]{4}-[0-9]{4}"></label>
            <label>
              成绩学期
              <select v-model="form.semester" class="ar-select">
                <option value="">待核实</option>
                <option value="1">第1学期</option>
                <option value="2">第2学期</option>
                  <option value="3">第3学期</option>
              </select>
            </label>
          </div>
          <p class="ar-error" role="alert" :hidden="!formError">{{ formError }}</p>
        </div>
        <div class="ar-dialog-footer">
          <button type="button" class="ar-button cursor-interaction" @click="closeDialog(editorDialog)">取消</button>
          <button type="submit" class="ar-button ar-primary cursor-interaction">保存记录</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
