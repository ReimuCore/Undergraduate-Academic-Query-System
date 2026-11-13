<script setup lang="ts">
import StatusTag from '@/components/StatusTag.vue'
import { useAcademicStore } from '@/stores/academic'
import type { CourseAttempt } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { compareSemester, formatAcademicTerm, formatMissingTerm, formatScore } from '@/utils/format'
import { findPlanCourse } from '@/utils/validate'
import { computed } from 'vue'

const props = defineProps<{
  modelValue: boolean
  attempt: CourseAttempt | null
}>()

const emit = defineEmits<{
  'update:modelValue': [boolean]
  edit: [CourseAttempt]
}>()

const store = useAcademicStore()
const isNarrow = useIsNarrow()
const size = computed(() => (isNarrow.value ? '92%' : '460px'))
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const history = computed(() => {
  const current = props.attempt
  if (!current) return []
  return store.attempts
    .filter((item) =>
      item.courseCode === current.courseCode
      || (current.recognizedCourseId != null && item.recognizedCourseId === current.recognizedCourseId),
    )
    .sort((left, right) => compareSemester(left.semester, right.semester))
})

const recognizedCourse = computed(() => findPlanCourse(store.selectedPlan, props.attempt?.recognizedCourseId ?? null))
const categoryName = computed(() =>
  store.selectedPlan?.categories.find((category) => category.id === props.attempt?.categoryId)?.name ?? '未分类',
)
</script>

<template>
  <el-drawer v-model="visible" :size="size" title="修读详情" append-to-body>
    <template v-if="attempt">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="课程代码">{{ attempt.courseCode }}</el-descriptions-item>
        <el-descriptions-item label="课程名称">{{ attempt.courseName }}</el-descriptions-item>
        <el-descriptions-item label="原始学分">{{ attempt.originalCredits }}</el-descriptions-item>
        <el-descriptions-item label="成绩学年学期">{{ formatMissingTerm(attempt.semester) }}</el-descriptions-item>
        <el-descriptions-item label="建议修读学期">{{ formatMissingTerm(formatAcademicTerm(attempt.suggestedAcademicYear, attempt.suggestedSemester)) }}</el-descriptions-item>
        <el-descriptions-item label="成绩">{{ formatScore(attempt.grade) }}</el-descriptions-item>
        <el-descriptions-item label="最大成绩">{{ formatScore(attempt.maximumGrade) }}</el-descriptions-item>
        <el-descriptions-item label="补考">{{ formatScore(attempt.makeupGrade) }}</el-descriptions-item>
        <el-descriptions-item label="重修">{{ formatScore(attempt.retakeGrade) }}</el-descriptions-item>
        <el-descriptions-item label="绩点">{{ formatScore(attempt.gradePoint) }}</el-descriptions-item>
        <el-descriptions-item label="修读结果">
          <StatusTag kind="outcome" :value="attempt.outcome" />
        </el-descriptions-item>
        <el-descriptions-item label="认定状态">
          <StatusTag kind="recognition" :value="attempt.recognitionStatus" />
        </el-descriptions-item>
        <el-descriptions-item label="认定学分">{{ attempt.recognizedCredits }}</el-descriptions-item>
        <el-descriptions-item label="认定课程">
          {{ recognizedCourse ? `${recognizedCourse.code} ${recognizedCourse.name}` : '未选择方案课程' }}
        </el-descriptions-item>
        <el-descriptions-item label="方案位置">{{ attempt.requirementGroupPath.join(' / ') || categoryName }}</el-descriptions-item>
        <el-descriptions-item label="源课程类别">{{ attempt.sourceCourseCategory || '—' }}</el-descriptions-item>
        <el-descriptions-item label="原因">{{ attempt.reason || '无' }}</el-descriptions-item>
        <el-descriptions-item label="来源">{{ attempt.source }}</el-descriptions-item>
      </el-descriptions>
      <h3>同一课程代码的记录</h3>
      <p class="history-note">补考和重修与正考成绩记在同一行。</p>
      <ol class="history">
        <li v-for="item in history" :key="item.id" :class="{ current: item.id === attempt.id }">
          <strong>{{ item.semester }}</strong>
          <span>{{ item.gradeDisplay }}</span>
          <StatusTag kind="outcome" :value="item.outcome" />
          <StatusTag kind="recognition" :value="item.recognitionStatus" />
          <p v-if="item.reason">{{ item.reason }}</p>
        </li>
      </ol>
      <el-button type="primary" @click="emit('edit', attempt)">编辑这条记录</el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
h3 {
  margin: 20px 0 8px;
  font-size: 15px;
}

.history-note {
  margin-bottom: 8px;
  color: var(--app-text-secondary);
}

.history {
  list-style: none;
  padding: 0;
  margin: 0 0 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.history li {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
}

.history li.current {
  border-color: #93c5fd;
  background: #f8fbff;
}

.history p {
  flex-basis: 100%;
  color: var(--app-text-secondary);
}
</style>
