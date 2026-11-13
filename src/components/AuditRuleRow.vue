<script setup lang="ts">
import StatusTag from '@/components/StatusTag.vue'
import type { AuditRuleResult } from '@/types'
import { formatMeasure, ruleTypeLabel } from '@/utils/format'
import { ref } from 'vue'

defineProps<{
  rule: AuditRuleResult
}>()

const emit = defineEmits<{
  evidence: []
  detail: []
}>()

const open = ref(false)

function checkLabel(state: 'completed' | 'missing' | 'pending') {
  if (state === 'completed') return '已完成'
  if (state === 'pending') return '待确认'
  return '未完成'
}
</script>

<template>
  <article class="rule">
    <div class="rule-main">
      <div>
        <div class="title-line">
          <StatusTag kind="rule" :value="rule.status" />
          <strong>{{ rule.name }}</strong>
          <span class="type">{{ ruleTypeLabel(rule.ruleType) }}</span>
        </div>
        <p>{{ rule.explanation }}</p>
      </div>
      <dl>
        <div>
          <dt>要求</dt>
          <dd>{{ formatMeasure(rule.requiredValue, rule.unit) }}</dd>
        </div>
        <div>
          <dt>当前已获</dt>
          <dd>{{ formatMeasure(rule.actualValue, rule.unit) }}</dd>
        </div>
        <div>
          <dt>缺口</dt>
          <dd>{{ formatMeasure(rule.gapValue, rule.unit) }}</dd>
        </div>
      </dl>
      <div class="row-actions">
        <el-button v-if="rule.courseChecks.length" link type="primary" @click="open = !open">
          {{ open ? '收起课程' : '展开课程' }}
        </el-button>
        <el-button link type="primary" @click="emit('evidence')">查看依据</el-button>
        <el-button link type="primary" @click="emit('detail')">规则详情</el-button>
      </div>
    </div>
    <ul v-if="open" class="checks">
      <li v-for="course in rule.courseChecks" :key="course.courseId">
        <b>{{ course.code }} {{ course.name }}</b>
        <span>{{ checkLabel(course.state) }} · {{ course.credits }} 学分 · {{ course.detail }}</span>
      </li>
    </ul>
  </article>
</template>

<style scoped>
.rule {
  border: 1px solid var(--app-border);
  border-radius: 8px;
  padding: 16px;
  background: #fff;
}

.rule-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 24px;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.type,
p,
.checks span {
  color: var(--app-text-secondary);
}

p {
  margin-top: 8px;
}

dl {
  display: flex;
  gap: 16px;
  margin: 0;
}

dt {
  color: var(--app-text-secondary);
  font-size: 12px;
}

dd {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
}

.row-actions {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.checks {
  list-style: none;
  padding: 12px 0 0;
  margin: 12px 0 0;
  border-top: 1px solid var(--app-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.checks li {
  display: flex;
  flex-direction: column;
}

@media (max-width: 720px) {
  .rule-main {
    grid-template-columns: 1fr;
  }
}
</style>
