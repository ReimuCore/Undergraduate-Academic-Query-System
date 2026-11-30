<script setup lang="ts">
import { calculatePassedAverage } from '@/services/scoreStats'
import { inferStudentIdentity } from '@/services/imports/classification'
import { useAcademicStore } from '@/stores/academic'
import { computed, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const store = useAcademicStore()
const router = useRouter()
const meanPopover = ref<{ hide: () => void } | null>(null)
const gpaPopover = ref<{ hide: () => void } | null>(null)

const summary = computed(() => store.report?.summary ?? null)
const progress = computed(() => store.report?.categoryProgress ?? [])
const average = computed(() => calculatePassedAverage(store.attempts, store.selectedPlan ?? undefined))

const identity = computed(() => {
  const student = store.student
  return {
    name: inferStudentIdentity(store.attempts).name || student?.name || '-',
    major: student?.major || store.selectedPlan?.major || '-',
    year: student?.enrollmentYear == null ? '-' : `${student.enrollmentYear}级`,
  }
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
const studyingCount = computed(() => summary.value?.courseCounts?.studying ?? 0)
const mappingCount = computed(() => summary.value?.pendingRecognitionCount ?? 0)

function categoryOf(id: string) {
  return progress.value.find((item) => item.categoryId === id) ?? null
}

const topGroups = computed(() => {
  const plan = store.selectedPlan
  if (plan?.structured) return progress.value.filter(item => plan.categories.some(category => category.id === item.categoryId && category.parentId === plan.rootCategoryId))
  return ['classroom', 'practical'].map(id => categoryOf(id)).filter(item => item != null)
})

const classroomChildren = computed(() => {
  const ids = new Set(
    (store.selectedPlan?.categories ?? []).filter((item) => item.parentId === (store.selectedPlan?.categories.find(category => category.academicRole === 'classroom')?.id ?? 'classroom')).map((item) => item.id),
  )
  return progress.value.filter((item) => ids.has(item.categoryId))
})

function childStatus(id: string, _earned: number, _required: number | null, status: string) {
  if (id === 'general_elective' && categoryOf('five_histories')?.status === 'unmet') return '缺五史课'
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
  const pending = mappingCount.value
  const rules = store.report?.ruleResults.filter(rule => rule.status !== 'met') ?? []
  const items = rules.slice(0, pending ? 2 : 3).map(rule => ({ id: rule.ruleId, title: rule.name, detail: rule.explanation, action: '查看审核', categoryId: rule.categoryId }))
  if (pending) items.unshift({ id: 'mappings', title: '核对 ' + pending + ' 门课程的对应关系', detail: '确认后更新各页的学分与进度。', action: '核对课程', categoryId: '' })
  return items
})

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

function openFocus(item: FocusItem) {
  if (store.personalMode && item.id === 'mappings') void router.push('/personal')
  else openAudit(item.categoryId)
}

function formatScore(value: number | null) {
  return value == null ? '—' : value.toFixed(2)
}

</script>

<template>
  <div class="aq-overview">
    <div class="aq-heading">
      <div>
        <h1>学业概览</h1>
        <p class="aq-identity" style="display: flex; flex-wrap: wrap; gap: 4px 18px"><span>{{ identity.name }}</span><span>{{ identity.major }}</span><span>{{ identity.year }}</span></p>
      </div>
    </div>

    <template v-if="summary">
      <section class="aq-grades-grid" aria-label="学分与学习成绩">
        <article class="aq-grade-card aq-grade-credit">
          <p class="aq-grade-head">已获学分 / 毕业要求</p>
          <div class="aq-credit-value"><strong>{{ summary.recognizedCredits }}</strong><span>/ {{ store.selectedPlan?.totalCreditsKnown === false ? '-' : summary.requiredCredits }} 学分</span></div>
          <div>
            <div class="aq-track" role="progressbar" aria-label="学分完成进度" :aria-valuenow="summary.recognizedCredits" aria-valuemin="0" :aria-valuemax="summary.requiredCredits">
              <div class="aq-fill" :style="{ width: barWidth(summary.recognizedCredits, summary.requiredCredits) }"></div>
            </div>
            <div class="aq-credit-caption"><span>完成 {{ store.selectedPlan?.totalCreditsKnown === false ? '-' : creditPercent + '%' }}</span><span>差额 {{ store.selectedPlan?.totalCreditsKnown === false ? '-' : creditGap }}</span></div>
          </div>
        </article>
        <article class="aq-grade-card">
          <div class="aq-grade-head"><span>已通过课程均分</span></div>
          <div class="aq-ring">
            <svg viewBox="0 0 120 120" role="img" :aria-label="`已通过课程学分加权均分${formatScore(average.average)}分，仅纳入60分及以上的有效数值成绩`">
              <circle cx="60" cy="60" r="50" fill="none" stroke="var(--aq-bg)" stroke-width="7"></circle>
              <circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke="var(--aq-teal)" stroke-width="7" stroke-linecap="round" :stroke-dasharray="ringDash" transform="rotate(-90 60 60)"></circle>
            </svg>
            <div class="aq-ring-value" aria-hidden="true"><strong>{{ formatScore(average.average) }}</strong><span v-if="average.average != null">分 / 100</span></div>
          </div>
          <div class="aq-grade-foot aq-grade-actions">
            <el-popover ref="meanPopover" :trigger="['hover', 'focus', 'click']" placement="bottom-end" :width="280" :show-after="120" :hide-after="100" popper-class="overview-score-popover">
              <template #reference><button type="button" class="aq-link cursor-interaction" @keydown.esc="meanPopover?.hide()">统计口径</button></template>
              <p>每门课取最高分，再按学分算平均。学分越多，占比越大。</p>
              <p>只算已通过的数字成绩，文字成绩和 0 学分课程不计入。</p>
            </el-popover>
          </div>
        </article>
        <article class="aq-grade-card">
          <div class="aq-grade-head"><span>平均学分绩点</span></div>
          <div class="aq-gpa-value">{{ gpaValue ?? '—' }}</div>
          <div class="aq-grade-foot aq-grade-actions">
            <el-popover ref="gpaPopover" :trigger="['hover', 'focus', 'click']" placement="bottom-end" :width="280" :show-after="120" :hide-after="100" popper-class="overview-score-popover">
              <template #reference><button type="button" class="aq-link cursor-interaction" @keydown.esc="gpaPopover?.hide()">查看来源</button></template>
              <p>取成绩单中每门课最高分对应的绩点，再按学分算平均。</p>
              <p>未通过的课程也计入；作废、缓考等未出分记录不计入。</p>
              <p v-if="gpaValue == null">部分课程缺少绩点，暂无法计算。</p>
            </el-popover>
          </div>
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
          <button type="button" class="aq-link cursor-interaction" @click="openFocus(item)">{{ item.action }}</button>
        </div>
      </section>
      <section class="aq-section" aria-labelledby="aq-progress-title">
        <div class="aq-section-head"><h2 id="aq-progress-title">课程类别进度</h2></div>
        <div v-for="item in topGroups" :key="item.categoryId" class="aq-category">
          <div class="aq-category-header"><strong>{{ item.name }}</strong><span>{{ item.recognizedCredits }} / {{ item.requiredCredits }} 学分</span></div>
          <div class="aq-track" role="progressbar" :aria-label="`${item.name}学分`" :aria-valuenow="item.recognizedCredits" aria-valuemin="0" :aria-valuemax="item.requiredCredits ?? 0">
            <div class="aq-fill" :style="{ width: barWidth(item.recognizedCredits, item.requiredCredits) }"></div>
          </div>
        </div>
      <div v-if="classroomChildren.length" class="aq-expand" :class="{ 'is-open': classroomOpen }">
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
    </template>
  </div>
</template>

<style>
#academic-clarity .aq-grade-actions { justify-content: flex-end; }
.overview-score-popover { max-width: calc(100vw - 24px); }
.overview-score-popover p { margin: 0; font-size: 12px; line-height: 1.7; }
.overview-score-popover p + p { margin-top: 8px; }
</style>
