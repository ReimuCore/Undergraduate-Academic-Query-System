<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CourseAttempt, CurriculumPlan } from '@/types'
import { evaluateStructuredPlan } from '@/services/structuredAudit'
import RuleNode from './RuleNode.vue'
import { completionRules } from '@/services/imports/courseComposition'

const props = defineProps<{ plan: CurriculumPlan; attempts: CourseAttempt[]; editable?: boolean }>()
const emit = defineEmits<{ selectRule: [ruleId: string, index: number | null] }>()
const scope = ref('major')
const scopes: Record<string, string> = { major: '主修', minor: '辅修', second_major: '第二专业', program_design: '方案设计', unknown: '适用范围待核对' }
const rules = computed(() => [...(props.plan.structured?.rules ?? []), ...completionRules(props.plan)].filter(rule => scope.value === 'all' || rule.scope === scope.value))
const result = computed(() => props.plan.structured ? evaluateStructuredPlan(props.plan, props.attempts) : null)
</script>

<template>
  <section class="structured-rules" aria-label="学分细则规则树">
    <div class="structured-toolbar"><h2>规则树</h2><select v-model="scope" aria-label="规则适用范围"><option value="all">全部范围</option><option v-for="(label, id) in scopes" :key="id" :value="id">{{ label }}</option></select></div>
    <article v-for="rule in rules" :key="rule.id" class="structured-card">
      <div class="structured-card-head"><h3>{{ rule.name }}</h3><span>{{ scopes[rule.scope] }} · {{ rule.modality === 'required' ? '要求' : '建议' }}</span></div>
      <ul class="logic-tree"><RuleNode :node="rule.expression" :evaluation="rule.modality === 'required' && ['major', 'unknown'].includes(rule.scope) ? result?.evaluations.get(rule.id) : undefined" :plan="plan" :rule-id="rule.id" :path="[]" :editable="editable && rule.scope === 'major' && rule.modality === 'required'" @select-rule="(key, index) => emit('selectRule', key, index)" /></ul>
    </article>
    <p v-if="!rules.length" class="structured-muted">此范围没有提取到规则。</p>
    <section v-if="plan.structured?.creditTransfers.length" class="structured-card">
      <h3>跨方向课程抵用</h3>
      <p v-for="transfer in plan.structured.creditTransfers" :key="transfer.id" class="structured-muted">选择「{{ plan.structured.coursePools.find(pool => pool.id === transfer.whenPoolSelected)?.name }}」时，「{{ plan.structured.coursePools.find(pool => pool.id === transfer.fromPoolId)?.name }}」的课程可计入「{{ plan.categories.find(category => category.id === transfer.toCategoryId)?.name }}」。同一课程只计算一次学分。</p>
      <p v-if="result?.transfersPending" class="logic-review">需先确认方向，才能应用对应抵用关系。</p>
    </section>
    <details v-if="plan.structured?.issues.length" class="structured-card"><summary>培养方案待核对事项（{{ plan.structured.issues.length }}）</summary><p v-for="(issue, index) in plan.structured.issues" :key="index" class="structured-muted">{{ issue.message }}</p></details>
  </section>
</template>

<style scoped>
.structured-rules { min-width: 0; display: grid; gap: 14px; }
.structured-toolbar, .structured-card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
h2 { font-size: 17px; font-weight: 500; margin: 0; } h3 { font-size: 14px; font-weight: 500; margin: 0; }
.structured-card { padding: 16px 18px; border: 1px solid var(--aq-border, #e1e7ef); border-radius: 8px; background: var(--aq-surface, white); }
.structured-card-head > span { color: var(--aq-subtle); font-size: 12px; }
.structured-muted { color: var(--aq-subtle, #708197); font-size: 12px; line-height: 1.7; margin: 5px 0; }
select { font: inherit; font-size: 12px; max-width: 100%; border: 1px solid var(--aq-border); padding: 6px 8px; border-radius: 5px; background: var(--aq-surface, white); color: inherit; }
.structured-selection { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; color: var(--aq-subtle); font-size: 12px; margin-top: 12px; }
summary { cursor: pointer; }
</style>
