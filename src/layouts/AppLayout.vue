<script setup lang="ts">
import ImportGradesDialog from '@/components/ImportGradesDialog.vue'
import SideNav from '@/components/SideNav.vue'
import { useAcademicStore } from '@/stores/academic'
import { planVersionLabel } from '@/utils/format'
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const store = useAcademicStore()
const route = useRoute()
const router = useRouter()
const personalRoute = computed(() => route.name === 'personal')

const planLine = computed(() => {
  const plan = store.selectedPlan
  if (!plan) return '未选择方案'
  const version = planVersionLabel(plan.version)
  return [plan.major, version ? `${version}方案` : ''].filter(Boolean).join(' · ')
})

const contentClass = computed(() => (
  route.name === 'records' || route.name === 'curriculum' || route.name === 'audit' ? 'aq-content is-flush' : 'aq-content'
))

onMounted(() => {
  void store.init()
})

function goAudit() {
  void router.push('/audit')
}
</script>

<template>
  <div id="academic-clarity">
    <aside class="aq-side" aria-label="系统导航">
      <SideNav />
    </aside>
    <div class="aq-workspace">
      <header class="aq-bar">
        <span>{{ personalRoute ? '个人学业分析' : planLine }}</span>
        <span class="aq-chip">{{ store.personalMode ? '当前档案 · 本机试算' : '演示数据' }}</span>
      </header>
      <main v-loading="store.loading && !store.ready" :class="contentClass">
        <p v-if="!personalRoute && store.personalMode" class="aq-stale">正在查看当前个人档案。课程对应和文件导入请到“个人学业分析”页操作；本页展示试算结果。</p>
        <p v-if="!personalRoute && store.ready && store.reportStale" class="aq-stale">
          成绩或培养方案已变化，上次审核结果已过期。
          <button type="button" class="aq-link cursor-interaction" @click="goAudit">查看毕业审核</button>
        </p>
        <router-view v-if="store.ready" />
        <p v-else-if="!store.loading" class="aq-identity">演示数据没有加载成功，请刷新页面。</p>
      </main>
    </div>
    <ImportGradesDialog />
  </div>
</template>
