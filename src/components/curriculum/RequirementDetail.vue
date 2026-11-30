<script setup lang="ts">
import GroupCourseList from '@/components/curriculum/GroupCourseList.vue'
import type { CourseCategory, PlanCourse } from '@/types'
import {
  ancestorIds,
  categoryBadgeClass,
  categoryStatusText,
  categoryTitle,
  childStatusText,
  creditsMet,
  formatCredit,
} from '@/utils/curriculumPlan'
import { computed } from 'vue'

const props = defineProps<{
  category: CourseCategory
  categories: CourseCategory[]
  courses: PlanCourse[]
  resetKey: number
  evidence: string[]
}>()

const emit = defineEmits<{
  select: [id: string]
  openCourse: [course: PlanCourse]
}>()

const chain = computed(() => [...ancestorIds(props.categories, props.category.id), props.category.id])
const children = computed(() => props.categories.filter((item) => item.parentId === props.category.id))
const byId = computed(() => new Map(props.categories.map((item) => [item.id, item])))
const showCredits = computed(() => props.category.showCreditValues === true)
const required = computed(() => props.category.requiredCredits ?? 0)
const earned = computed(() => props.category.sourceEarnedCredits ?? 0)
const percent = computed(() => (required.value ? Math.min(100, (100 * earned.value) / required.value) : 0))
const unmetChildren = computed(() => children.value.filter((child) => !creditsMet(child)).length)
const poolNote = computed(() => chain.value.some((id) => id === 'professional_elective' || id === 'general_elective' || id === 'personalized'))
const statusLabel = computed(() => {
  const text = categoryStatusText(props.category)
  return text === '学分已满足' || text === '学分未满' ? '' : text
})

function titleOf(id: string) {
  const category = byId.value.get(id)
  return category ? categoryTitle(category) : id
}
</script>

<template>
  <section class="cp-detail" aria-labelledby="cp-category-title">
    <nav class="cp-breadcrumb" aria-label="当前分类路径">
      <template v-for="(id, index) in chain" :key="id">
        <span v-if="index > 0" aria-hidden="true">/</span>
        <span v-if="id === category.id" aria-current="location">{{ titleOf(id) }}</span>
        <button v-else type="button" class="cursor-interaction" @click="emit('select', id)">{{ titleOf(id) }}</button>
      </template>
    </nav>
    <div class="cp-category-top">
      <h2 id="cp-category-title">{{ categoryTitle(category) }}</h2>
      <span v-if="statusLabel" :class="categoryBadgeClass(category)">{{ statusLabel }}</span>
    </div>
    <p v-if="category.completionCourseId" class="cp-caption completion-progress">必修 {{ courses.length }} 门 · 已通过 {{ courses.filter(course => course.studyStatus === 'passed').length }} 门</p>
    <div class="cp-rule">
      <div v-show="showCredits" class="cp-stats">
        <div class="cp-stat">
          <p>要求学分</p>
          <strong>{{ formatCredit(category.requiredCredits) }}</strong><span>学分</span>
        </div>
        <div class="cp-stat">
          <p>已获学分</p>
          <strong>{{ formatCredit(category.sourceEarnedCredits) }}</strong><span>学分</span>
        </div>
        <div v-if="category.sourceIndicator === 'node_not_passed'" class="cp-stat cp-gap">
          <p>待满足子类</p>
          <strong>{{ unmetChildren }}</strong><span>类</span>
        </div>
        <div v-else class="cp-stat cp-gap">
          <p>待修学分</p>
          <strong>{{ formatCredit(category.sourceMissingCredits) }}</strong><span>学分</span>
        </div>
      </div>
      <div
        v-show="showCredits && category.requiredCredits"
        class="cp-rule-track"
        role="progressbar"
        :aria-label="`${categoryTitle(category)}已获${formatCredit(category.sourceEarnedCredits)}学分，要求${formatCredit(category.requiredCredits)}学分`"
        aria-valuemin="0"
        :aria-valuemax="required"
        :aria-valuenow="Math.min(earned, required)"
      >
        <div class="cp-rule-fill" :style="{ width: `${percent}%` }"></div>
      </div>
      <div class="cp-rule-bottom">
        <el-popover :trigger="['hover', 'focus']" placement="bottom-start" :width="300" :show-after="120">
          <template #reference><button id="cp-rule-evidence" type="button" class="cp-link cursor-interaction">查看规则依据</button></template>
          <p v-for="line in evidence" :key="line">{{ line }}</p>
        </el-popover>
      </div>
    </div>
    <section v-show="children.length > 0" class="cp-child-section" aria-label="子类要求">
      <div>
        <button
          v-for="child in children"
          :key="child.id"
          type="button"
          class="cp-child-row cursor-interaction"
          @click="emit('select', child.id)"
        >
          <span>{{ categoryTitle(child) }}</span>
          <span class="cp-child-values">
            <span>{{ formatCredit(child.sourceEarnedCredits) }} / {{ formatCredit(child.requiredCredits) }}学分</span>
            <em v-if="childStatusText(child) !== '学分已满足'" :class="{ 'cp-ok': creditsMet(child) }">{{ childStatusText(child) }}</em>
          </span>
        </button>
      </div>
    </section>
    <GroupCourseList
      :courses="courses"
      :category="category"
      :reset-key="resetKey"
      :pool-note="poolNote"
      @select="emit('select', $event)"
      @open-course="emit('openCourse', $event)"
    />
  </section>
</template>

<style scoped>
.completion-progress { padding: 0 18px; }
</style>
