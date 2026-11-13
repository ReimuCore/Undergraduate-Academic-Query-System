<script setup lang="ts">
import type { CourseCategory, PlanCourse } from '@/types'
import { planNodeKind, planStudyClass, planStudyLabel, suggestedTerm } from '@/utils/curriculumPlan'
import { computed, ref, watch } from 'vue'

const PAGE_SIZE = 8

const props = defineProps<{
  courses: PlanCourse[]
  category: CourseCategory
  resetKey: number
  poolNote: boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  openCourse: [course: PlanCourse]
}>()

type StatusSort = 'default' | 'passed' | 'failed' | 'not_taken'

const keyword = ref('')
const filter = ref<'all' | 'unfinished'>('all')
const page = ref(1)
const sortMode = ref<StatusSort>('default')
const sortCycle: StatusSort[] = ['default', 'passed', 'failed', 'not_taken']
const sortRanks: Record<Exclude<StatusSort, 'default'>, string[]> = {
  passed: ['passed', 'failed', 'not_taken'],
  failed: ['failed', 'not_taken', 'passed'],
  not_taken: ['not_taken'],
}

watch(
  () => props.resetKey,
  () => {
    keyword.value = ''
    filter.value = 'all'
    page.value = 1
    sortMode.value = 'default'
  },
)

const unfinishedCount = computed(() => props.courses.filter((course) => course.studyStatus !== 'passed').length)

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  const list = props.courses.filter((course) => {
    if (filter.value === 'unfinished' && course.studyStatus === 'passed') return false
    if (!text) return true
    return `${course.name} ${course.code}`.toLowerCase().includes(text)
  })
  const order = sortMode.value === 'default' ? [] : sortRanks[sortMode.value]
  if (order.length === 0) return list
  const buckets = new Map(order.map((status) => [status, [] as PlanCourse[]]))
  const rest: PlanCourse[] = []
  for (const course of list) {
    const bucket = buckets.get(course.studyStatus ?? '')
    if (bucket) bucket.push(course)
    else rest.push(course)
  }
  return [...order.flatMap((status) => buckets.get(status) ?? []), ...rest]
})

const sortLabel = computed(() => {
  if (sortMode.value === 'passed') return '当前排序：已通过、未通过、未修'
  if (sortMode.value === 'failed') return '当前排序：未通过、未修、已通过'
  if (sortMode.value === 'not_taken') return '当前排序：未修优先，其余保持默认顺序'
  return '按修读状态排序，当前为默认排序'
})

const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const currentPage = computed(() => Math.min(page.value, pages.value))
const pageStart = computed(() => (currentPage.value - 1) * PAGE_SIZE)
const visibleCourses = computed(() => filtered.value.slice(pageStart.value, pageStart.value + PAGE_SIZE))

const emptyText = computed(() => {
  if (keyword.value.trim() || filter.value !== 'all') return '没有匹配的课程，请调整搜索或筛选条件。'
  if (props.category.id === 'five_histories') return '五史课仍需1学分。当前快照未列出具体课程，可对照开课目录选择。'
  if (planNodeKind(props.category) === 'information') return '活动认定结果待核实。对应课程“创新与创业”在实践教学中查看。'
  if (props.category.id === 'other_courses') return '当前快照没有其他课程记录。'
  return '本类别暂无课程记录。'
})

const rangeText = computed(() => {
  const total = filtered.value.length
  const begin = total ? pageStart.value + 1 : 0
  const end = Math.min(pageStart.value + PAGE_SIZE, total)
  return `${begin}–${end} / 共${total}门`
})

function setFilter(next: 'all' | 'unfinished') {
  filter.value = next
  page.value = 1
}

function onSearch() {
  page.value = 1
}

function cycleSort() {
  const index = sortCycle.indexOf(sortMode.value)
  sortMode.value = sortCycle[(index + 1) % sortCycle.length] ?? 'default'
  page.value = 1
}

function go(next: number) {
  page.value = Math.min(Math.max(1, next), pages.value)
}

function termOf(course: PlanCourse) {
  return suggestedTerm(course.suggestedSemester)
}
</script>

<template>
  <section class="cp-course-section" aria-labelledby="cp-courses-title">
    <div class="cp-course-heading">
      <h3 id="cp-courses-title">对应课程</h3>
      <input
        v-model="keyword"
        class="cp-search"
        type="search"
        aria-label="搜索当前类别的课程名称或代码"
        placeholder="搜索本类课程"
        @input="onSearch"
      >
    </div>
    <div class="cp-course-controls">
      <div class="cp-filter-group" role="group" aria-label="筛选课程完成状态">
        <button type="button" class="cp-filter cursor-interaction" :aria-pressed="filter === 'all' ? 'true' : 'false'" @click="setFilter('all')">
          全部 {{ courses.length }}
        </button>
        <button type="button" class="cp-filter cursor-interaction" :aria-pressed="filter === 'unfinished' ? 'true' : 'false'" @click="setFilter('unfinished')">
          未完成 {{ unfinishedCount }}
        </button>
      </div>
      <span class="cp-caption" aria-live="polite">共{{ filtered.length }}门</span>
    </div>
    <table class="cp-table" aria-label="当前类别对应课程">
      <colgroup><col><col><col><col></colgroup>
      <thead>
        <tr>
          <th scope="col">课程名称 / 代码</th>
          <th scope="col">学分</th>
          <th scope="col">建议学期</th>
          <th scope="col">
            <span class="cp-status-head">
              修读状态
              <button
                type="button"
                class="cp-sort cursor-interaction"
                :data-sort="sortMode"
                :aria-pressed="sortMode === 'default' ? 'false' : 'true'"
                :aria-label="sortLabel"
                :title="sortLabel"
                @click="cycleSort"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="m3 8 4-4 4 4" />
                  <path d="M7 4v16" />
                  <path d="m21 16-4 4-4-4" />
                  <path d="M17 20V4" />
                </svg>
              </button>
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="visibleCourses.length === 0">
          <td class="cp-empty" colspan="4">
            {{ emptyText }}
            <template v-if="planNodeKind(category) === 'information'">
              <br>
              <button type="button" class="cp-link cursor-interaction" @click="emit('select', 'practical')">查看实践教学</button>
            </template>
          </td>
        </tr>
        <tr v-for="course in visibleCourses" :key="course.id">
          <td class="cp-course-cell">
            <button type="button" class="cp-course-link cursor-interaction" @click="emit('openCourse', course)">{{ course.name }}</button>
            <div class="cp-code">
              {{ course.code }} · {{ course.courseNatureLabel || '课程' }}
              <span class="cp-mobile-credit"> · {{ course.credits }}学分</span>
            </div>
          </td>
          <td class="cp-credit-cell">{{ course.credits }}</td>
          <td class="cp-term cp-term-cell">
            <template v-if="termOf(course)">
              {{ termOf(course)?.year }}<small>第{{ termOf(course)?.semester }}学期</small>
            </template>
            <template v-else>按计划安排</template>
          </td>
          <td class="cp-status-cell">
            <span :class="planStudyClass(course.studyStatus)">{{ planStudyLabel(course.studyStatus) }}</span>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-show="filtered.length > 0" class="cp-pages">
      <span>{{ rangeText }}</span>
      <div class="cp-page-buttons">
        <button type="button" class="cursor-interaction" :disabled="currentPage === 1" @click="go(currentPage - 1)">上一页</button>
        <span>{{ currentPage }} / {{ pages }}</span>
        <button type="button" class="cursor-interaction" :disabled="currentPage === pages" @click="go(currentPage + 1)">下一页</button>
      </div>
    </div>
    <p v-show="poolNote" class="cp-pool-note">选修课程按分组要求完成，课程池中的未修记录不等于全部必修。</p>
  </section>
</template>
