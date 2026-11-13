<script setup lang="ts">
import StatusTag from '@/components/StatusTag.vue'
import type { AuditRuleResult, SourceReference } from '@/types'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { formatMeasure, outcomeLabel, recognitionLabel } from '@/utils/format'
import { computed } from 'vue'

const props = defineProps<{
  modelValue: boolean
  rule: AuditRuleResult | null
  source: SourceReference | null
}>()

const emit = defineEmits<{ 'update:modelValue': [boolean] }>()
const isNarrow = useIsNarrow()
const size = computed(() => (isNarrow.value ? '92%' : '520px'))
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const checkLabel = (state: 'completed' | 'missing' | 'pending') => {
  if (state === 'completed') return '已完成'
  if (state === 'pending') return '待确认'
  return '未完成'
}
</script>

<template>
  <el-drawer v-model="visible" :size="size" title="规则详情" append-to-body>
    <template v-if="rule">
      <div class="head">
        <StatusTag kind="rule" :value="rule.status" />
        <strong>{{ rule.name }}</strong>
      </div>
      <p class="explain">{{ rule.explanation }}</p>
      <div class="numbers">
        <span>要求 {{ formatMeasure(rule.requiredValue, rule.unit) }}</span>
        <span>当前 {{ formatMeasure(rule.actualValue, rule.unit) }}</span>
        <span>缺口 {{ formatMeasure(rule.gapValue, rule.unit) }}</span>
      </div>
      <h3 v-if="rule.courseChecks.length">指定课程</h3>
      <ul v-if="rule.courseChecks.length" class="checks">
        <li v-for="course in rule.courseChecks" :key="course.courseId">
          <b>{{ course.code }} {{ course.name }}</b>
          <span>{{ checkLabel(course.state) }} · {{ course.detail }}</span>
        </li>
      </ul>
      <h3>关联修读</h3>
      <el-empty v-if="rule.relatedAttempts.length === 0" description="没有关联的修读记录" />
      <div v-else class="table-scroll">
        <el-table :data="rule.relatedAttempts" size="small" style="min-width: 640px">
          <el-table-column prop="courseCode" label="代码" width="110" />
          <el-table-column prop="courseName" label="课程" min-width="140" />
          <el-table-column prop="semester" label="学期" width="120" />
          <el-table-column label="结果" width="110">
            <template #default="{ row }">{{ outcomeLabel(row.outcome) }}</template>
          </el-table-column>
          <el-table-column label="认定" width="90">
            <template #default="{ row }">{{ recognitionLabel(row.recognitionStatus) }}</template>
          </el-table-column>
          <el-table-column label="计入学分" width="90">
            <template #default="{ row }">{{ row.countedCredits }}</template>
          </el-table-column>
          <el-table-column prop="reason" label="说明" min-width="180" />
        </el-table>
      </div>
      <h3>原文依据</h3>
      <el-alert type="info" show-icon :closable="false" title="依据摘录为示例文本，不是学校正式文件原文。" />
      <p v-if="source" class="source">{{ source.fileName }} · {{ source.location }}<br />{{ source.excerpt }}</p>
      <p v-else class="source">没有找到依据。</p>
    </template>
  </el-drawer>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.explain,
.source {
  margin: 12px 0;
}

.numbers {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  color: var(--app-text-secondary);
}

h3 {
  margin: 20px 0 8px;
  font-size: 15px;
}

.checks {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.checks li {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.checks span,
.source {
  color: var(--app-text-secondary);
}
</style>
