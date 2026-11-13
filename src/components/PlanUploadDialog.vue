<script setup lang="ts">
import PlanForm from '@/components/PlanForm.vue'
import { createUploadSample } from '@/mocks/demoData'
import { useAcademicStore } from '@/stores/academic'
import type { CurriculumPlan } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { formatFileSize } from '@/utils/format'
import { createId } from '@/utils/id'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [boolean]
  submit: [payload: { plan: CurriculumPlan; confirm: boolean; makeCurrent: boolean }]
}>()

const store = useAcademicStore()
const isNarrow = useIsNarrow()
const fileInput = ref<HTMLInputElement | null>(null)
const fileMeta = ref<{ name: string; size: number } | null>(null)
const parsing = ref(false)
const preview = ref<CurriculumPlan | null>(null)

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})
const width = computed(() => (isNarrow.value ? '96%' : '980px'))

watch(visible, (open) => {
  if (!open) return
  fileMeta.value = null
  preview.value = null
  parsing.value = false
})

function chooseFile() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const allowed = /\.(pdf|doc|docx)$/i.test(file.name)
  if (!allowed) ElMessage.warning('请选择 Word 或 PDF 文件。当前仍只会准备示例解析结果。')
  // 只记录文件信息，不读取正文。
  fileMeta.value = { name: file.name, size: file.size }
  await preparePreview()
}

async function preparePreview() {
  const base = store.selectedPlan ?? store.plans.find((plan) => plan.status === 'confirmed')
  if (!base) {
    ElMessage.warning('还没有可参考的培养方案')
    return
  }
  parsing.value = true
  preview.value = null
  try {
    await new Promise((resolve) => window.setTimeout(resolve, 700))
    const sample = createUploadSample(base)
    sample.id = createId('plan')
    preview.value = sample
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '演示解析没有完成')
  } finally {
    parsing.value = false
  }
}

function onSubmit(payload: { plan: CurriculumPlan; confirm: boolean; makeCurrent: boolean }) {
  emit('submit', payload)
}
</script>

<template>
  <el-dialog v-model="visible" title="上传培养方案" :width="width" append-to-body>
    <div class="upload-body">
      <div class="file-row">
        <el-button type="primary" @click="chooseFile">选择 Word 或 PDF</el-button>
        <el-button :loading="parsing" @click="preparePreview">使用示例解析</el-button>
        <span v-if="fileMeta">{{ fileMeta.name }} · {{ formatFileSize(fileMeta.size) }}</span>
      </div>
      <input ref="fileInput" class="hidden-input" type="file" accept=".pdf,.doc,.docx" @change="onFileChange" />
      <el-alert
        v-if="fileMeta || preview"
        type="warning"
        show-icon
        :closable="false"
        title="当前为演示模式，下面展示的是示例解析结果，不是该文件的真实内容。"
      />
      <p v-if="parsing" class="muted">正在准备演示解析结果……</p>
      <PlanForm v-if="preview" :source="preview" :submitting="store.loading" @submit="onSubmit" />
      <el-empty v-else-if="!parsing" description="选择文件或使用示例解析后，可以校对方案内容" />
    </div>
  </el-dialog>
</template>

<style scoped>
.upload-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.file-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.hidden-input {
  display: none;
}

.muted {
  color: var(--app-text-secondary);
}
</style>
