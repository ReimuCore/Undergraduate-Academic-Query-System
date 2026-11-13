<script setup lang="ts">
import { buildAttempts } from '@/mocks/demoData'
import { useAcademicStore } from '@/stores/academic'
import type { AttemptOutcome, CourseAttempt, RecognitionStatus } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { formatFileSize, outcomeLabel, recognitionLabel } from '@/utils/format'
import { validateAttempt } from '@/utils/validate'
import { computed, ref, watch } from 'vue'

interface PreviewRow extends CourseAttempt {
  errors: string[]
}

const store = useAcademicStore()
const isNarrow = useIsNarrow()
const step = ref(0)
const fileMeta = ref<{ name: string; size: number } | null>(null)
const rows = ref<PreviewRow[]>([])
const validated = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const outcomeOptions: AttemptOutcome[] = ['passed', 'failed', 'in_progress', 'pending_grade']
const recognitionOptions: RecognitionStatus[] = ['unspecified', 'recognized', 'pending', 'excluded']

const visible = computed({
  get: () => store.importDialogOpen,
  set: (value: boolean) => {
    store.importDialogOpen = value
  },
})

const width = computed(() => (isNarrow.value ? '96%' : '980px'))
const errorCount = computed(() => rows.value.filter((row) => row.errors.length > 0).length)

watch(visible, (open) => {
  if (!open) return
  step.value = 0
  fileMeta.value = null
  rows.value = []
  validated.value = false
})

function chooseFile() {
  fileInput.value?.click()
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  // 演示模式只保留文件名和大小，不读取文件内容。
  fileMeta.value = { name: file.name, size: file.size }
  loadSample()
}

function loadSample() {
  rows.value = buildAttempts().map((attempt) => ({ ...attempt, errors: [] }))
  validated.value = false
  step.value = 1
}

function validateRows() {
  const plan = store.selectedPlan
  rows.value = rows.value.map((row) => ({
    ...row,
    errors: validateAttempt(row, plan),
  }))
  validated.value = rows.value.every((row) => row.errors.length === 0)
  return validated.value
}

function markDirty() {
  validated.value = false
}

function goConfirm() {
  if (!validateRows()) return
  step.value = 2
}

const mergePreview = computed(() => {
  let replaced = 0
  let imported = 0
  const existing = store.attempts
  const seen = new Set<string>()
  for (const row of rows.value) {
    const key = `${row.courseCode}|${row.semester}|${row.outcome}`
    if (seen.has(row.id) || seen.has(key)) continue
    seen.add(row.id)
    seen.add(key)
    const found = existing.some((attempt) =>
      attempt.id === row.id || (attempt.courseCode === row.courseCode && attempt.semester === row.semester && attempt.outcome === row.outcome),
    )
    if (found) replaced += 1
    else imported += 1
  }
  return { replaced, imported }
})

async function confirmImport() {
  if (!validateRows()) {
    step.value = 1
    return
  }
  await store.importAttempts(rows.value.map((row) => {
    const { errors, ...attempt } = row
    void errors
    return attempt
  }))
}
</script>

<template>
  <el-dialog v-model="visible" title="导入成绩" :width="width" append-to-body destroy-on-close>
    <el-steps :active="step" finish-status="success" align-center class="steps">
      <el-step title="选择文件" />
      <el-step title="预览校对" />
      <el-step title="确认导入" />
    </el-steps>

    <section v-if="step === 0" class="step-body">
      <p>选择本机上的成绩文件，或直接载入一份内置示例成绩。</p>
      <div class="step-actions">
        <el-button type="primary" @click="chooseFile">选择文件</el-button>
        <el-button @click="loadSample">载入示例成绩</el-button>
      </div>
      <input ref="fileInput" class="hidden-input" type="file" @change="onFileChange" />
    </section>

    <section v-else-if="step === 1" class="step-body">
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        title="当前为演示模式，预览使用示例数据，并未读取文件内容。"
      />
      <p v-if="fileMeta" class="file-meta">已选择文件：{{ fileMeta.name }}（{{ formatFileSize(fileMeta.size) }}）。解析结果来自内置示例。</p>
      <p v-else class="file-meta">当前预览来自“载入示例成绩”。</p>
      <div class="table-scroll">
        <el-table :data="rows" max-height="420" style="min-width: 980px">
          <el-table-column label="课程代码" width="130">
            <template #default="{ row }">
              <el-input v-model="row.courseCode" @input="markDirty" />
            </template>
          </el-table-column>
          <el-table-column label="课程名称" min-width="160">
            <template #default="{ row }">
              <el-input v-model="row.courseName" @input="markDirty" />
            </template>
          </el-table-column>
          <el-table-column label="原始学分" width="120">
            <template #default="{ row }">
              <el-input-number v-model="row.originalCredits" :min="0" :step="0.5" controls-position="right" @change="markDirty" />
            </template>
          </el-table-column>
          <el-table-column label="学期" width="140">
            <template #default="{ row }">
              <el-input v-model="row.semester" @input="markDirty" />
            </template>
          </el-table-column>
          <el-table-column label="成绩" width="120">
            <template #default="{ row }">
              <el-input v-model="row.gradeDisplay" @input="markDirty" />
            </template>
          </el-table-column>
          <el-table-column label="修读结果" width="130">
            <template #default="{ row }">
              <el-select v-model="row.outcome" @change="markDirty">
                <el-option v-for="item in outcomeOptions" :key="item" :label="outcomeLabel(item)" :value="item" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="认定状态" width="120">
            <template #default="{ row }">
              <el-select v-model="row.recognitionStatus" @change="markDirty">
                <el-option v-for="item in recognitionOptions" :key="item" :label="recognitionLabel(item)" :value="item" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="校验" min-width="220">
            <template #default="{ row }">
              <span v-if="row.errors.length === 0" class="ok">{{ validated ? '通过' : '待校验' }}</span>
              <span v-else class="bad">{{ row.errors.join('；') }}</span>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </section>

    <section v-else class="step-body">
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        title="即将写入的仍是演示数据。相同记录编号，或相同的课程代码、学期与修读结果，会替换原记录，不会重复累加。"
      />
      <ul class="summary">
        <li>预览 {{ rows.length }} 条</li>
        <li>预计新增 {{ mergePreview.imported }} 条</li>
        <li>预计替换 {{ mergePreview.replaced }} 条</li>
      </ul>
      <p>写入后，原来的审核结果会标记为过期，需要重新执行审核。</p>
    </section>

    <template #footer>
      <el-button v-if="step > 0" @click="step -= 1">上一步</el-button>
      <el-button @click="visible = false">取消</el-button>
      <el-button v-if="step === 1" @click="validateRows">校验</el-button>
      <el-button v-if="step === 1" type="primary" :disabled="errorCount > 0 && validated" @click="goConfirm">下一步</el-button>
      <el-button v-if="step === 2" type="primary" :loading="store.loading" @click="confirmImport">确认导入</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.steps {
  margin-bottom: 20px;
}

.step-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.step-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.hidden-input {
  display: none;
}

.file-meta,
.summary {
  margin: 0;
  color: var(--app-text-secondary);
}

.ok {
  color: var(--app-success);
}

.bad {
  color: var(--app-danger);
}
</style>
