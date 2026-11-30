<script setup lang="ts">
import StatusTag from '@/components/StatusTag.vue'
import { useAcademicStore } from '@/stores/academic'
import { useIsNarrow } from '@/composables/useIsNarrow'
import { ElMessageBox } from 'element-plus'
import { computed } from 'vue'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [boolean]
  browse: [planId: string]
  edit: [planId: string]
}>()

const store = useAcademicStore()
const isNarrow = useIsNarrow()
const size = computed(() => (isNarrow.value ? '92%' : '520px'))
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

async function usePlan(planId: string) {
  await store.selectPlan(planId)
  emit('browse', planId)
}

async function makeDraft(planId: string) {
  const createdId = await store.createDraft(planId)
  emit('browse', createdId)
  emit('edit', createdId)
}

async function remove(planId: string) {
  try {
    await ElMessageBox.confirm('删除后不能恢复这份草稿。已确认的原版本不会受影响。', '删除草稿', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  await store.removeDraft(planId)
}
</script>

<template>
  <el-drawer v-model="visible" :size="size" title="管理方案" append-to-body>
    <p class="intro">这里只管理本机保存的方案，没有登录和权限。草稿可以查看和修改，确认后才能用于审核。</p>
    <article v-for="plan in store.plans" :key="plan.id" class="plan-item">
      <div class="plan-title">
        <strong>{{ plan.name }}</strong>
        <StatusTag kind="plan" :value="plan.status" />
      </div>
      <p>{{ plan.version }} · {{ plan.applicableYear }} · {{ plan.totalCreditsKnown === false ? '-' : plan.totalRequiredCredits }} 学分</p>
      <p v-if="plan.basedOnVersion">基于 {{ plan.basedOnVersion }}</p>
      <p>{{ plan.note }}</p>
      <div class="actions">
        <el-button link type="primary" @click="emit('browse', plan.id)">查看</el-button>
        <el-button v-if="plan.status === 'confirmed'" link type="primary" @click="usePlan(plan.id)">设为审核方案</el-button>
        <el-button v-if="!plan.structured" link type="primary" @click="makeDraft(plan.id)">基于此版本创建草稿</el-button>
        <el-button v-if="plan.status === 'draft'" link type="primary" @click="emit('edit', plan.id)">编辑草稿</el-button>
        <el-button v-if="plan.status === 'draft'" link type="danger" @click="remove(plan.id)">删除草稿</el-button>
      </div>
    </article>
  </el-drawer>
</template>

<style scoped>
.intro {
  color: var(--app-text-secondary);
}

.plan-item {
  border: 1px solid var(--app-border);
  border-radius: 8px;
  padding: 12px;
  margin-top: 12px;
}

.plan-title {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.plan-item p {
  margin-top: 6px;
  color: var(--app-text-secondary);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 8px;
}
</style>
