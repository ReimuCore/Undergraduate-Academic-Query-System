<script setup lang="ts">
import type { RuleStatus } from '@/types'
import { computed } from 'vue'

const props = defineProps<{
  recognized: number
  required: number | null
  pending: number
  status: RuleStatus
}>()

const percent = computed(() => {
  if (!props.required || props.required <= 0) return 0
  return Math.min(100, Math.round((props.recognized / props.required) * 100))
})
</script>

<template>
  <div class="credit-progress">
    <div class="meta">
      <span>已获 {{ recognized }} 学分</span>
      <span v-if="required != null"> / 要求 {{ required }} 学分</span>
      <span class="pending">在修未计入 {{ pending }} 学分</span>
    </div>
    <div class="track" aria-hidden="true">
      <div class="fill" :class="status" :style="{ width: `${percent}%` }"></div>
    </div>
  </div>
</template>

<style scoped>
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-bottom: 8px;
  color: var(--app-text-secondary);
  font-size: 13px;
}

.pending {
  color: var(--app-pending);
}

.track {
  height: 8px;
  border-radius: 99px;
  background: #e5e7eb;
  overflow: hidden;
}

.fill {
  height: 100%;
  border-radius: inherit;
}

.fill.met {
  background: #16a34a;
}

.fill.unmet {
  background: #ea580c;
}

.fill.pending {
  background: #4f46e5;
}
</style>
