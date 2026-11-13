<script setup lang="ts">
import type { AttemptOutcome, PlanStatus, RecognitionStatus, RuleStatus } from '@/types'
import { outcomeLabel, planStatusLabel, recognitionLabel, ruleStatusLabel } from '@/utils/format'
import { computed } from 'vue'

const props = defineProps<{
  kind: 'rule' | 'outcome' | 'recognition' | 'plan'
  value: RuleStatus | AttemptOutcome | RecognitionStatus | PlanStatus
}>()

const label = computed(() => {
  if (props.kind === 'rule') return ruleStatusLabel(props.value as RuleStatus)
  if (props.kind === 'outcome') return outcomeLabel(props.value as AttemptOutcome)
  if (props.kind === 'recognition') return recognitionLabel(props.value as RecognitionStatus)
  return planStatusLabel(props.value as PlanStatus)
})

const tone = computed(() => {
  if (props.kind === 'plan') return props.value === 'confirmed' ? 'met' : 'pending'
  if (props.kind === 'outcome') {
    if (props.value === 'passed') return 'met'
    if (props.value === 'failed') return 'unmet'
    return 'pending'
  }
  if (props.kind === 'recognition') {
    if (props.value === 'recognized') return 'met'
    if (props.value === 'excluded' || props.value === 'unspecified') return 'muted'
    return 'pending'
  }
  if (props.value === 'met') return 'met'
  if (props.value === 'unmet') return 'unmet'
  return 'pending'
})
</script>

<template>
  <span class="status-tag" :class="tone">{{ label }}</span>
</template>

<style scoped>
.status-tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.met {
  color: var(--app-success);
  background: var(--app-success-bg);
}

.unmet {
  color: var(--app-warning);
  background: var(--app-warning-bg);
}

.pending {
  color: var(--app-pending);
  background: var(--app-pending-bg);
}

.muted {
  color: var(--app-text-secondary);
  background: #f1f5f9;
}
</style>
