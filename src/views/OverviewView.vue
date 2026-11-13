<script setup lang="ts">
import { calculatePassedAverage } from '@/services/scoreStats'
import { useAcademicStore } from '@/stores/academic'
import { computed, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const store = useAcademicStore()
const router = useRouter()
const detailId = ref<'mean' | 'gpa' | null>(null)
const lastTrigger = ref<HTMLElement | null>(null)

const summary = computed(() => store.report?.summary ?? null)
const progress = computed(() => store.report?.categoryProgress ?? [])
const average = computed(() => calculatePassedAverage(store.attempts))

const identityLine = computed(() => {
  const student = store.student
  if (!student) return ''
  const year = student.enrollmentYear == null ? '' : `${student.enrollmentYear}级`
  return [student.name, student.major, year].filter(Boolean).join(' · ')
})

const creditPercent = computed(() => {
  const required = summary.value?.requiredCredits ?? 0
  const earned = summary.value?.recognizedCredits ?? 0
  if (required <= 0) return 0
  return Math.min(100, Math.round((earned / required) * 1000) / 10)
})

const creditGap = computed(() => {
  const required = summary.value?.requiredCredits ?? 0
  const earned = summary.value?.recognizedCredits ?? 0
  return Math.round(Math.max(0, required - earned) * 10) / 10
})

const ringDash = computed(() => {
  const row = average.value
  if (row.average == null || row.credits <= 0) return '0 100'
  return `${Math.min(100, Math.max(0, row.weightedTotal / row.credits))} 100`
})

const gpaValue = computed(() => summary.value?.gpa ?? store.student?.gpa ?? null)
const gpaSource = computed(() => (summary.value?.basis === 'local_simulation' || store.reportStale ? '快照值' : '教务记录'))
const studyingCount = computed(() => summary.value?.courseCounts?.studying ?? 0)
const mappingCount = computed(() => summary.value?.pendingRecognitionCount ?? 0)

function categoryOf(id: string) {
  return progress.value.find((item) => item.categoryId === id) ?? null
}

const topGroups = computed(() => ['classroom', 'practical'].map((id) => categoryOf(id)).filter((item) => item != null))

const classroomChildren = computed(() => {
  const ids = new Set(
    (store.selectedPlan?.categories ?? []).filter((item) => item.parentId === 'classroom').map((item) => item.id),
  )
  return progress.value.filter((item) => ids.has(item.categoryId))
})

function childStatus(id: string, earned: number, required: number | null, status: string) {
  if (id === 'general_elective' && categoryOf('five_histories')?.status === 'unmet') return '缺五史课'
  if (required != null && earned + 0.001 >= required && status !== 'unmet') return '已满足'
  if (status === 'met') return '已满足'
  if (status === 'pending') return '待核实'
  return '未满足'
}

function statusClass(id: string, earned: number, required: number | null, status: string) {
  return childStatus(id, earned, required, status) === '已满足' ? 'aq-met' : 'aq-unmet'
}

function barWidth(earned: number, required: number | null) {
  if (required == null || required <= 0) return '0%'
  return `${Math.min(100, Math.round((earned / required) * 10000) / 100)}%`
}

interface FocusItem {
  id: string
  title: string
  detail: string
  action: string
  categoryId: string
}

const focusItems = computed<FocusItem[]>(() => {
  const items: FocusItem[] = []
  const five = categoryOf('five_histories')
  const general = categoryOf('general_elective')
  if (five?.requiredCredits != null && five.recognizedCredits + 0.001 < five.requiredCredits) {
    const gap = Math.round((five.requiredCredits - five.recognizedCredits) * 10) / 10
    const generalMet = general?.requiredCredits != null && general.recognizedCredits + 0.001 >= general.requiredCredits
    items.push({
      id: 'five-histories',
      title: `五史课待修 ${gap} 学分`,
      detail: generalMet ? '通识总学分已够，仍需完成这一类别。' : '这一类别尚未完成。',
      action: '查看要求',
      categoryId: 'five_histories',
    })
  }
  if (mappingCount.value > 0) {
    items.push({
      id: 'mappings',
      title: `核实 ${mappingCount.value} 组课程对应`,
      detail: '部分已修课程与方案中的课程代码不同。',
      action: '查看课程',
      categoryId: 'major',
    })
  }
  const internship = practiceState('CST035')
  const thesis = practiceState('CST063')
  if (internship !== 'passed' || thesis !== 'passed') {
    const internshipText = internship === 'passed' ? '' : internship === 'not_taken' ? '毕业实习未修' : '毕业实习未通过'
    const thesisText = thesis === 'passed' ? '' : thesis === 'not_taken' ? '毕业设计未修' : '毕业设计未通过'
    const title = internship !== 'passed' && thesis !== 'passed'
      ? '毕业实习与毕业设计尚未完成'
      : internship !== 'passed'
        ? '毕业实习尚未完成'
        : '毕业设计尚未完成'
    items.push({
      id: 'practice',
      title,
      detail: `${[internshipText, thesisText].filter(Boolean).join('，')}。`,
      action: '查看实践要求',
      categoryId: 'practical',
    })
  }
  return items.slice(0, 3)
})

function practiceState(code: string) {
  const attempt = store.attempts.find((item) => item.courseCode === code)
  if (attempt?.outcome === 'passed') return 'passed'
  if (attempt?.outcome === 'failed') return 'failed'
  if (attempt?.outcome === 'in_progress') return 'studying'
  const course = store.selectedPlan?.courses.find((item) => item.code === code)
  if (course?.studyStatus === 'passed') return 'passed'
  if (course?.studyStatus === 'failed') return 'failed'
  if (course?.studyStatus === 'studying') return 'studying'
  return 'not_taken'
}

const classroomOpen = ref(false)
const panelRef = ref<HTMLElement | null>(null)
const innerRef = ref<HTMLElement | null>(null)
const arrowRef = ref<SVGElement | null>(null)
const expandEasing = 'cubic-bezier(.22, 1, .36, 1)'
let expandToken = 0

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function readAngle(element: Element) {
  const value = getComputedStyle(element).transform
  const matched = value.match(/^matrix\(([^)]+)\)$/)
  if (!matched) return 0
  const [a, b] = matched[1].split(',').map((part) => Number(part.trim()))
  return Math.atan2(b, a) * (180 / Math.PI)
}

function clearExpandMotion(elements: Array<HTMLElement | SVGElement>) {
  for (const element of elements) element.getAnimations().forEach((animation) => animation.cancel())
}

function settleClassroom(opening: boolean, panel: HTMLElement, inner: HTMLElement, arrow: SVGElement) {
  clearExpandMotion([panel, inner, arrow])
  panel.style.height = opening ? 'auto' : '0px'
  panel.style.overflow = opening ? 'visible' : 'hidden'
  inner.style.opacity = opening ? '1' : '0'
  inner.style.transform = opening ? 'translateY(0px)' : 'translateY(-4px)'
  arrow.style.transform = opening ? 'rotate(180deg)' : 'rotate(0deg)'
}

function toggleClassroom() {
  const panel = panelRef.value
  const inner = innerRef.value
  const arrow = arrowRef.value
  if (!panel || !inner || !arrow) return
  const opening = !classroomOpen.value
  classroomOpen.value = opening
  const token = ++expandToken
  const fromHeight = panel.getBoundingClientRect().height
  const fromOpacity = getComputedStyle(inner).opacity
  const fromShift = getComputedStyle(inner).transform
  const fromAngle = readAngle(arrow)
  const shift = fromShift === 'none' ? 'translateY(0px)' : fromShift
  clearExpandMotion([panel, inner, arrow])
  panel.style.height = `${fromHeight}px`
  panel.style.overflow = 'hidden'
  inner.style.opacity = fromOpacity
  inner.style.transform = shift
  arrow.style.transform = `rotate(${fromAngle}deg)`

  if (prefersReducedMotion()) {
    settleClassroom(opening, panel, inner, arrow)
    return
  }

  const duration = opening ? 240 : 180
  const toHeight = opening ? inner.scrollHeight : 0
  const heightAnim = panel.animate(
    [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }],
    { duration, easing: expandEasing, fill: 'forwards' },
  )
  inner.animate(
    [
      { opacity: fromOpacity, transform: shift },
      { opacity: opening ? 1 : 0, transform: opening ? 'translateY(0px)' : 'translateY(-4px)' },
    ],
    { duration, easing: expandEasing, fill: 'forwards' },
  )
  arrow.animate(
    [{ transform: `rotate(${fromAngle}deg)` }, { transform: `rotate(${opening ? 180 : 0}deg)` }],
    { duration, easing: expandEasing, fill: 'forwards' },
  )
  heightAnim.onfinish = () => {
    if (token !== expandToken) return
    settleClassroom(opening, panel, inner, arrow)
  }
}

onUnmounted(() => {
  const panel = panelRef.value
  const inner = innerRef.value
  const arrow = arrowRef.value
  clearExpandMotion([panel, inner, arrow].filter((item) => item != null))
})

function openAudit(categoryId?: string) {
  void router.push(categoryId ? { path: '/audit', query: { tab: 'details', category: categoryId } } : '/audit')
}

function openDetail(id: 'mean' | 'gpa', event: MouseEvent) {
  detailId.value = id
  lastTrigger.value = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
}

function closeDetail() {
  detailId.value = null
  lastTrigger.value?.focus()
}

function formatScore(value: number | null) {
  return value == null ? '—' : value.toFixed(2)
}

const detailTitle = computed(() => {
  if (detailId.value === 'mean') return '已通过课程均分的统计口径'
  if (detailId.value === 'gpa') return '平均学分绩点来源'
  return ''
})

const detailLines = computed(() => {
  if (detailId.value === 'mean') {
    const row = average.value
    if (row.average == null) return ['当前没有可计入均分的课程。未过、未修、在修不参与。']
    return [
      `仅纳入状态为已修、最大成绩为60分及以上有效数值、学分大于0的课程。当前共${row.courseCount}门，${row.credits}学分。`,
      `按“最大成绩×课程学分”的合计除以纳入课程的学分合计，${row.weightedTotal}÷${row.credits}=${formatScore(row.average)}分。`,
      '未过、未修、在修课程全部排除。补考或重修通过的课程采用该行最大成绩，不使用未通过的首次成绩重复计入。',
      '“及格”“优秀”等文字成绩没有确定的百分制换算规则，暂不计入数值均分；0学分课程不参与学分加权。',
    ]
  }
  if (detailId.value === 'gpa') {
    return [
      `${formatScore(gpaValue.value)}来自${store.recordsUpdatedAt}学业情况页面的GPA汇总。`,
      '当前缺少完整的官方绩点统计和课程重修计入规则，因此保留教务记录值。',
      '均分试算与教务GPA各自保留统计口径，不将两者直接换算。',
    ]
  }
  return []
})
</script>

<template>
  <div class="aq-overview">
    <div class="aq-heading">
      <div>
        <h1>学业概览</h1>
        <p class="aq-identity">{{ identityLine }}</p>
      </div>
      <button type="button" class="aq-button aq-button-primary cursor-interaction" @click="openAudit()">查看毕业审核</button>
    </div>

    <template v-if="summary">
      <section class="aq-grades-grid" aria-label="学分与学习成绩">
        <article class="aq-grade-card aq-grade-credit">
          <p class="aq-grade-head">已获学分 / 毕业要求</p>
          <div class="aq-credit-value"><strong>{{ summary.recognizedCredits }}</strong><span>/ {{ summary.requiredCredits }} 学分</span></div>
          <div>
            <div class="aq-track" role="progressbar" aria-label="学分完成进度" :aria-valuenow="summary.recognizedCredits" aria-valuemin="0" :aria-valuemax="summary.requiredCredits">
              <div class="aq-fill" :style="{ width: barWidth(summary.recognizedCredits, summary.requiredCredits) }"></div>
            </div>
            <div class="aq-credit-caption"><span>完成 {{ creditPercent }}%</span><span>差额 {{ creditGap }}</span></div>
            <p class="aq-credit-small">在修学分尚未计入</p>
          </div>
        </article>
        <article class="aq-grade-card">
          <div class="aq-grade-head"><span>已通过课程均分</span><span class="aq-grade-tag">试算</span></div>
          <div class="aq-ring">
            <svg viewBox="0 0 120 120" role="img" :aria-label="`已通过课程学分加权均分${formatScore(average.average)}分，仅纳入60分及以上的有效数值成绩`">
              <circle cx="60" cy="60" r="50" fill="none" stroke="var(--aq-bg)" stroke-width="7"></circle>
              <circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke="var(--aq-teal)" stroke-width="7" stroke-linecap="round" :stroke-dasharray="ringDash" transform="rotate(-90 60 60)"></circle>
            </svg>
            <div class="aq-ring-value" aria-hidden="true"><strong>{{ formatScore(average.average) }}</strong><span v-if="average.average != null">分 / 100</span></div>
          </div>
          <div class="aq-grade-foot"><span>学分加权</span><button type="button" class="aq-link cursor-interaction" @click="openDetail('mean', $event)">统计口径</button></div>
        </article>
        <article class="aq-grade-card">
          <div class="aq-grade-head"><span>平均学分绩点</span><span class="aq-grade-tag">GPA</span></div>
          <div class="aq-gpa-value">{{ gpaValue ?? '—' }}</div>
          <div class="aq-grade-foot"><span>{{ gpaSource }}</span><button type="button" class="aq-link cursor-interaction" @click="openDetail('gpa', $event)">查看来源</button></div>
        </article>
      </section>
      <div class="aq-substats">
        <span>当前在修<strong>{{ studyingCount }} 门 · {{ summary.pendingCredits }} 学分</strong></span>
        <span>课程对应待核实<strong>{{ mappingCount }} 组</strong></span>
      </div>
      <section class="aq-section" aria-labelledby="aq-priorities">
        <div class="aq-section-head">
          <h2 id="aq-priorities">接下来关注什么</h2>
          <button type="button" class="aq-link cursor-interaction" @click="openAudit()">查看完整审核</button>
        </div>
        <div v-for="item in focusItems" :key="item.id" class="aq-task">
          <span class="aq-dot" :class="{ 'aq-dot-blue': item.id === 'mappings' }"></span>
          <div>
            <h3>{{ item.title }}</h3>
            <p>{{ item.detail }}</p>
          </div>
          <button type="button" class="aq-link cursor-interaction" @click="openAudit(item.categoryId)">{{ item.action }}</button>
        </div>
      </section>
      <section class="aq-detail" :hidden="detailId == null" aria-live="polite">
        <div class="aq-section-head">
          <h3>{{ detailTitle }}</h3>
          <button type="button" class="aq-link cursor-interaction" @click="closeDetail">收起</button>
        </div>
        <ul>
          <li v-for="line in detailLines" :key="line">{{ line }}</li>
        </ul>
      </section>
      <section class="aq-section" aria-labelledby="aq-progress-title">
        <div class="aq-section-head"><h2 id="aq-progress-title">课程类别进度</h2></div>
        <div v-for="item in topGroups" :key="item.categoryId" class="aq-category">
          <div class="aq-category-header"><strong>{{ item.name }}</strong><span>{{ item.recognizedCredits }} / {{ item.requiredCredits }} 学分</span></div>
          <div class="aq-track" role="progressbar" :aria-label="`${item.name}学分`" :aria-valuenow="item.recognizedCredits" aria-valuemin="0" :aria-valuemax="item.requiredCredits ?? 0">
            <div class="aq-fill" :style="{ width: barWidth(item.recognizedCredits, item.requiredCredits) }"></div>
          </div>
        </div>
        <div class="aq-expand" :class="{ 'is-open': classroomOpen }">
          <button type="button" class="aq-expand-toggle cursor-interaction" :aria-expanded="classroomOpen" @click="toggleClassroom">
            <svg ref="arrowRef" class="aq-expand-arrow" xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>
            展开课堂教学分类
          </button>
          <div ref="panelRef" class="aq-expand-panel">
            <div ref="innerRef" class="aq-expand-body">
              <table class="aq-table">
                <thead>
                  <tr><th scope="col">类别</th><th scope="col">已获 / 要求</th><th scope="col">状态</th></tr>
                </thead>
                <tbody>
                  <tr v-for="item in classroomChildren" :key="item.categoryId">
                    <td>{{ item.name }}</td>
                    <td>{{ item.recognizedCredits }} / {{ item.requiredCredits }}</td>
                    <td :class="statusClass(item.categoryId, item.recognizedCredits, item.requiredCredits, item.status)">
                      {{ childStatus(item.categoryId, item.recognizedCredits, item.requiredCredits, item.status) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
      <footer class="aq-footer">
        <span>数据更新于 {{ store.recordsUpdatedAt }}</span>
        <span>模拟审核结果仅供学业安排参考</span>
      </footer>
    </template>
  </div>
</template>
