<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useAcademicStore } from '@/stores/academic'
import type { CourseAttempt, CurriculumPlan } from '@/types'

const props = defineProps<{
  courseCode?: string; courseId?: string; plan?: CurriculumPlan; attempts?: CourseAttempt[]
  confirmMapping?: (code: string, targetId: string) => void | Promise<void>
}>()
const store = useAcademicStore()
const visible = ref(false), saving = ref(false), choices = ref<Record<string, string>>({})
const plan = computed(() => props.plan ?? store.selectedPlan)
const notices = computed(() => {
  const groups = new Map<string, CourseAttempt[]>()
  for (const row of props.attempts ?? store.attempts) {
    if ((!row.codeMismatchPending && !row.nameMismatchPending) || row.recognitionStatus === 'excluded') continue
    if (props.courseCode ? row.courseCode !== props.courseCode : !props.courseId || row.recognizedCourseId !== props.courseId && !row.candidateCourseIds?.includes(props.courseId)) continue
    const rows = groups.get(row.courseCode) ?? []; rows.push(row); groups.set(row.courseCode, rows)
  }
  return [...groups].map(([code, rows]) => ({
    code, name: rows[0]!.courseName, credits: [...new Set(rows.map(row => row.originalCredits))].join(' / '),
    targetId: rows[0]!.recognizedCourseId ?? '', nameDifferent: rows.some(row => row.nameMismatchPending),
    candidates: (plan.value?.courses ?? []).filter(course => rows.some(row => row.candidateCourseIds?.includes(course.id) || row.recognizedCourseId === course.id)),
  }))
})
const hasNameDifference = computed(() => notices.value.some(row => row.nameDifferent))
const valid = computed(() => notices.value.length > 0 && notices.value.every(row => row.candidates.some(course => course.id === choices.value[row.code])))
function open() {
  choices.value = Object.fromEntries(notices.value.map(row => [row.code, row.targetId || (row.candidates.length === 1 ? row.candidates[0]!.id : '')]))
  visible.value = true
}
async function confirm() {
  if (saving.value || !valid.value) return
  const selected = notices.value.map(row => ({ code: row.code, targetId: choices.value[row.code]! }))
  saving.value = true
  try {
    for (const row of selected) await (props.confirmMapping ?? store.confirmCourseNameMapping)(row.code, row.targetId)
    visible.value = false
    ElMessage.success('课程对应已确认')
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '确认没有保存，请重试') }
  finally { saving.value = false }
}
</script>

<template>
  <button v-if="notices.length" type="button" class="course-name-notice" :aria-label="(hasNameDifference ? '确认课程名称差异：' : '确认同名课程课号差异：') + notices.map(row => row.name).join('、')" :title="hasNameDifference ? '课号相同，课程名称不同，点击确认' : '课程名称相同，课号不同，点击确认'" @click.stop.prevent="open" />
  <el-dialog v-model="visible" :title="hasNameDifference ? '确认课程名称差异' : '确认同名课程对应'" width="min(600px, 94vw)" append-to-body :close-on-click-modal="!saving" :show-close="!saving" :close-on-press-escape="!saving">
    <div v-for="row in notices" :key="row.code" class="name-notice-item">
      <strong>{{ row.name }}</strong>
      <p v-if="row.nameDifferent && row.candidates[0]">方案课程：<b>{{ row.candidates[0].name }}</b></p>
      <p>成绩单课号：<b>{{ row.code }}</b> · 原学分：{{ row.credits }}</p>
      <label v-if="row.candidates.length > 1">选择对应方案课程
        <select v-model="choices[row.code]" :aria-label="row.code + '对应方案课程'"><option value="">请选择课号与类别</option><option v-for="course in row.candidates" :key="course.id" :value="course.id">{{ course.code || '-' }} · {{ course.name }} · {{ course.creditsKnown === false ? '-' : course.credits }} 学分 · {{ plan?.categories.find(category => category.id === course.categoryId)?.name }}</option></select>
      </label>
      <p v-else-if="row.candidates[0]">方案课号：<b>{{ row.candidates[0].code || '-' }}</b> · 要求学分：{{ row.candidates[0].creditsKnown === false ? '-' : row.candidates[0].credits }}</p>
    </div>
    <template #footer><el-button :disabled="saving" @click="visible = false">暂不确认</el-button><el-button type="primary" :disabled="!valid" :loading="saving" @click="confirm">确认对应</el-button></template>
  </el-dialog>
</template>

<style scoped>
.course-name-notice { display: inline-block; vertical-align: middle; width: 11px; height: 11px; padding: 0; margin-left: 6px; border: 1px solid #d29c22; border-radius: 50%; background: #f3c34d; cursor: pointer; flex-shrink: 0; }
.course-name-notice:hover { box-shadow: 0 0 0 3px rgb(243 195 77 / 20%); }
.course-name-notice:focus-visible { outline: 2px solid #b67c0d; outline-offset: 3px; }
.name-notice-item { padding: 14px; margin: 12px 0; border: 1px solid var(--aq-border, #e1e7ef); border-radius: 7px; font-size: 13px; }
.name-notice-item p { margin: 9px 0; } .name-notice-item select { display: block; max-width: 100%; margin-top: 8px; padding: 6px; font: inherit; }
</style>
