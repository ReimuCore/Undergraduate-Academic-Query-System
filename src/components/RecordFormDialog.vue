<script setup lang="ts">
import { snapshotFieldsOf } from '@/mocks/snapshotData'
import { useAcademicStore } from '@/stores/academic'
import type { AttemptInput, AttemptOutcome, CourseAttempt, RecognitionStatus, ScoreValue } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { outcomeLabel, recognitionLabel } from '@/utils/format'
import { validateAttempt } from '@/utils/validate'
import { computed, reactive, ref, watch } from 'vue'

const props = defineProps<{
  modelValue: boolean
  attempt: CourseAttempt | null
}>()

const emit = defineEmits<{ 'update:modelValue': [boolean] }>()
const store = useAcademicStore()
const isNarrow = useIsNarrow()
const errors = ref<string[]>([])

const emptyForm = (): AttemptInput => ({
  courseCode: '',
  courseName: '',
  originalCredits: 2,
  semester: '',
  gradeDisplay: '',
  outcome: 'passed',
  recognitionStatus: 'unspecified',
  recognizedCourseId: null,
  recognizedCredits: 0,
  reason: '',
  source: '手动录入（示例）',
  categoryId: store.selectedPlan?.categories[0]?.id ?? '',
})

const form = reactive<AttemptInput>(emptyForm())
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})
const width = computed(() => (isNarrow.value ? '94%' : '680px'))
const title = computed(() => (props.attempt ? '编辑修读记录' : '新增修读记录'))
const semesterOptions = ['2023-2024-1', '2023-2024-2', '2024-2025-1', '2024-2025-2', '2025-2026-1', '2025-2026-2']
const outcomeOptions: AttemptOutcome[] = ['passed', 'failed', 'in_progress', 'pending_grade']
const recognitionOptions: RecognitionStatus[] = ['unspecified', 'recognized', 'pending', 'excluded']

watch(visible, (open) => {
  if (!open) return
  errors.value = []
  const next = props.attempt
    ? {
        courseCode: props.attempt.courseCode,
        courseName: props.attempt.courseName,
        originalCredits: props.attempt.originalCredits,
        semester: props.attempt.semester,
        gradeDisplay: props.attempt.gradeDisplay,
        outcome: props.attempt.outcome,
        recognitionStatus: props.attempt.recognitionStatus,
        recognizedCourseId: props.attempt.recognizedCourseId,
        recognizedCredits: props.attempt.recognizedCredits,
        reason: props.attempt.reason,
        source: props.attempt.source,
        categoryId: props.attempt.categoryId,
      }
    : emptyForm()
  Object.assign(form, next)
})

function onRecognizedCourse(courseId: string | null) {
  form.recognizedCourseId = courseId
  const course = store.selectedPlan?.courses.find((item) => item.id === courseId)
  if (!course) return
  form.recognizedCredits = course.credits
  form.categoryId = course.categoryId
}

function parseScore(text: string): ScoreValue {
  const trimmed = text.trim()
  if (!trimmed) return null
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed)
  return trimmed
}

async function submit() {
  errors.value = validateAttempt(form, store.selectedPlan)
  if (errors.value.length > 0) return
  try {
    await store.saveAttempt({
      ...snapshotFieldsOf(props.attempt),
      ...form,
      grade: parseScore(form.gradeDisplay),
    }, props.attempt?.id)
    visible.value = false
  } catch {
    // 服务失败时的提示由 store 统一弹出。
  }
}
</script>

<template>
  <el-dialog v-model="visible" :title="title" :width="width" append-to-body>
    <el-alert
      v-if="errors.length"
      type="error"
      show-icon
      :closable="false"
      class="error-box"
      :title="errors.join('；')"
    />
    <el-form label-position="top">
      <div class="grid">
        <el-form-item label="课程代码" required>
          <el-input v-model="form.courseCode" />
        </el-form-item>
        <el-form-item label="课程名称" required>
          <el-input v-model="form.courseName" />
        </el-form-item>
        <el-form-item label="原始学分" required>
          <el-input-number v-model="form.originalCredits" :min="0" :step="0.5" style="width: 100%" />
        </el-form-item>
        <el-form-item label="成绩学年学期">
          <el-select v-model="form.semester" filterable allow-create default-first-option style="width: 100%">
            <el-option v-for="item in semesterOptions" :key="item" :label="item" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item label="成绩" required>
          <el-input v-model="form.gradeDisplay" placeholder="数字，或优秀、合格等文字" />
        </el-form-item>
        <el-form-item label="修读结果" required>
          <el-select v-model="form.outcome" style="width: 100%">
            <el-option v-for="item in outcomeOptions" :key="item" :label="outcomeLabel(item)" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item label="认定状态" required>
          <el-select v-model="form.recognitionStatus" style="width: 100%">
            <el-option v-for="item in recognitionOptions" :key="item" :label="recognitionLabel(item)" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item label="课程类别" required>
          <el-select v-model="form.categoryId" style="width: 100%">
            <el-option
              v-for="category in store.selectedPlan?.categories ?? []"
              :key="category.id"
              :label="category.name"
              :value="category.id"
            />
          </el-select>
        </el-form-item>
      </div>
      <el-form-item label="认定到的方案课程">
        <el-select
          :model-value="form.recognizedCourseId"
          clearable
          filterable
          placeholder="请显式选择，不会按课程名称自动认定"
          style="width: 100%"
          @update:model-value="onRecognizedCourse"
        >
          <el-option
            v-for="course in store.selectedPlan?.courses ?? []"
            :key="course.id"
            :label="`${course.code} ${course.name}（${course.credits} 学分）`"
            :value="course.id"
          />
        </el-select>
      </el-form-item>
      <div class="grid">
        <el-form-item label="认定学分">
          <el-input-number v-model="form.recognizedCredits" :min="0" :step="0.5" :disabled="form.recognitionStatus !== 'recognized'" style="width: 100%" />
        </el-form-item>
        <el-form-item label="来源">
          <el-input v-model="form.source" />
        </el-form-item>
      </div>
      <el-form-item label="认定或不计入原因">
        <el-input v-model="form.reason" type="textarea" :rows="3" placeholder="待确认或不计入时请填写原因" />
      </el-form-item>
      <p class="hint">成绩学年可以留空。认定学分只在状态为“已认定”时生效。</p>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="store.loading" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 16px;
}

.error-box {
  margin-bottom: 12px;
}

.hint {
  color: var(--app-text-secondary);
}

@media (max-width: 640px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
