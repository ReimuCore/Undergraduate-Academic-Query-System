<script setup lang="ts">
import { computed } from 'vue'
import type { CurriculumPlan } from '@/types'
import type { RuleExpression, RuleEvaluation, CourseSelector } from '@/types/structured'
import { ruleSelectionKey } from '@/services/structuredAudit'

const props = defineProps<{ node: RuleExpression; evaluation?: RuleEvaluation; plan: CurriculumPlan; ruleId?: string; path?: number[]; editable?: boolean }>()
const emit = defineEmits<{ selectRule: [ruleId: string, index: number | null] }>()
const selectionKey = computed(() => ruleSelectionKey(props.ruleId ?? '', props.path ?? []))
function select(event: Event) { const value = (event.target as HTMLSelectElement).value; emit('selectRule', selectionKey.value, value === '' ? null : Number(value)) }
const title = computed(() => ({ AND: 'AND 全部条件', OR: 'OR 任选其一', CHOOSE: 'CHOOSE 选取分支', CREDITS: '学分', COURSE_COUNT: '门数', COURSE: '课程', RATIO: '比例', PREREQUISITE: '先修', REVIEW: '待核对' }[props.node.op]))
const amount = computed(() => {
  const node = props.node
  if (node.op === 'CREDITS') return '≥ ' + node.min + ' 学分'
  if (node.op === 'COURSE_COUNT') return '至少 ' + node.min + ' 门' + (node.max == null ? '' : '，选用至多 ' + node.max + ' 门')
  if (node.op === 'CHOOSE') return '至少 ' + node.min + ' 个分支' + (node.max == null ? '' : '，选用至多 ' + node.max + ' 个')
  if (node.op === 'RATIO') return '≥ ' + node.minPercent + '%'
  return ''
})
const selector = computed<CourseSelector | null>(() => 'selector' in props.node ? props.node.selector : null)
const names = computed(() => {
  const selection = selector.value
  if (!selection) return ''
  if (selection.kind === 'all') return '本方案全部课程'
  return [...selection.categoryIds.map(id => props.plan.categories.find(category => category.id === id)?.name ?? id), ...selection.poolIds.map(id => props.plan.structured?.coursePools.find(pool => pool.id === id)?.name ?? id), ...selection.courseIds.map(id => props.plan.courses.find(course => course.id === id)?.name ?? id)].join(' ∪ ')
})
const courseName = (id: string) => props.plan.courses.find(course => course.id === id)?.name ?? id
const courseCode = computed(() => { const node = props.node; return node.op === 'COURSE' ? props.plan.courses.find(course => course.id === node.courseId)?.code || courseName(node.courseId) : '' })
</script>

<template>
  <li class="logic-node">
    <details v-if="'children' in node" open>
      <summary><span class="logic-badge" :class="node.op.toLowerCase()">{{ title }}</span><span>{{ node.label }}</span><strong v-if="amount">{{ amount }}</strong></summary>
      <label v-if="editable && node.op === 'OR'" class="logic-note" style="display: block">核对分支 <select :value="plan.ruleSelections?.[selectionKey] ?? ''" :aria-label="node.label + '核对分支'" @change="select"><option value="">自动比较各分支</option><option v-for="(child, index) in node.children" :key="index" :value="index">{{ child.label }}</option></select></label>
      <ul class="logic-tree"><RuleNode v-for="(child, index) in node.children" :key="index" :node="child" :evaluation="evaluation?.children[index]" :plan="plan" :rule-id="ruleId" :path="[...(path ?? []), index]" :editable="editable" @select-rule="(key, index) => emit('selectRule', key, index)" /></ul>
    </details>
    <template v-else>
      <div class="logic-line"><span class="logic-badge" :class="node.op.toLowerCase()">{{ title }}</span><span>{{ node.label }}</span><strong v-if="amount">{{ amount }}</strong></div>
      <p v-if="names" class="logic-note">{{ names }}</p>
      <p v-if="evaluation?.actual != null && ['CREDITS', 'COURSE_COUNT', 'RATIO'].includes(node.op)" class="logic-note">已计入 {{ evaluation.actual }}{{ node.op === 'CREDITS' ? ' 学分' : node.op === 'RATIO' ? '%' : ' 门' }}</p>
      <p v-if="node.op === 'COURSE'" class="logic-note">{{ courseCode }}</p>
      <p v-if="node.op === 'PREREQUISITE'" class="logic-note">{{ node.beforeCourseIds.map(courseName).join('、') }} → {{ node.afterCourseIds.map(courseName).join('、') }}</p>
      <p v-if="node.op === 'REVIEW'" class="logic-review">{{ node.reason }}</p>
      <p v-else-if="evaluation?.status === 'pending'" class="logic-review">{{ evaluation.explanation }}</p>
    </template>
  </li>
</template>

<style>
.logic-tree { --logic-tree-line: var(--cp-tree-line, light-dark(#d4deeb, #42536b)); list-style: none; padding: 0 0 0 18px; margin: 10px 0 3px; display: flow-root; }
.logic-node { position: relative; padding: 7px 0; font-size: 13px; }
.logic-node::before { content: ''; position: absolute; width: 12px; height: 1px; left: -18px; top: 19px; background: var(--logic-tree-line); pointer-events: none; }
.logic-node::after { content: ''; position: absolute; width: 1px; left: -18px; top: 0; bottom: 0; background: var(--logic-tree-line); pointer-events: none; }
.logic-node:last-child::after { bottom: auto; height: 20px; }
.logic-node summary { cursor: pointer; line-height: 1.8; } .logic-line { display: flex; flex-wrap: wrap; gap: 7px; align-items: baseline; }
.logic-badge { display: inline-block; background: #edf2f7; color: #536b87; padding: 1px 7px; margin-right: 8px; border-radius: 4px; font-size: 11px; }
.logic-badge.or { background: #eee8fb; color: #7653b1; } .logic-badge.and { background: #e9f1ff; color: #3465aa; } .logic-badge.choose { background: #e8f6f2; color: #187b74; }
.logic-badge.review { color: #a27024; background: #fff1d8; } .logic-node strong { color: #3068b4; font-weight: 500; margin-left: 8px; }
.logic-note, .logic-review { margin: 4px 0 0 39px; color: var(--aq-subtle, #708197); font-size: 12px; line-height: 1.6; } .logic-review { color: #9b702c; }
</style>
