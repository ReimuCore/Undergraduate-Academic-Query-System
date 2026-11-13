<script setup lang="ts">
import type { SourceReference } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { computed } from 'vue'

const props = defineProps<{
  modelValue: boolean
  source: SourceReference | null
  title?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [boolean] }>()
const isNarrow = useIsNarrow()
const size = computed(() => (isNarrow.value ? '92%' : '420px'))
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})
</script>

<template>
  <el-drawer v-model="visible" :size="size" :title="title || '规则依据'" append-to-body>
    <el-alert
      type="info"
      show-icon
      :closable="false"
      title="以下内容是课程设计示例摘录，不是学校正式文件的页码或原文。"
    />
    <el-empty v-if="!source" description="没有找到对应依据" />
    <div v-else class="evidence">
      <p><span>来源文件</span>{{ source.fileName }}</p>
      <p><span>位置</span>{{ source.location }}</p>
      <p><span>摘录</span>{{ source.excerpt }}</p>
    </div>
  </el-drawer>
</template>

<style scoped>
.evidence {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.evidence p {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.evidence span {
  color: var(--app-text-secondary);
  font-size: 12px;
}
</style>
