<script setup lang="ts">
import ImportGradesDialog from '@/components/ImportGradesDialog.vue'
import SideNav from '@/components/SideNav.vue'
import { useAcademicStore } from '@/stores/academic'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const store = useAcademicStore()
const route = useRoute()
const router = useRouter()
const mounted = ref(false)
const welcomeOpen = ref(false)
const welcomeKey = 'uaqs.welcome.seen.v1'

const contentClass = computed(() => (
  route.name === 'records' || route.name === 'curriculum' || route.name === 'audit' ? 'aq-content is-flush' : 'aq-content'
))

onMounted(async () => {
  mounted.value = true
  if (!store.ready) await store.init()
  if (!store.ready || store.hasImportedData) return
  try {
    if (localStorage.getItem(welcomeKey)) return
    localStorage.setItem(welcomeKey, '1')
  } catch { /* 本地存储不可用时仍允许关闭欢迎弹窗并继续导入。 */ }
  welcomeOpen.value = true
})

watch([() => store.ready, () => store.hasImportedData], ([ready, imported]) => {
  if (ready && !imported && route.name !== 'personal') void router.replace('/personal')
})

function startImport() {
  welcomeOpen.value = false
  void router.push('/personal')
}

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
      <main v-loading="store.loading && !store.ready" :class="contentClass">
        <p v-if="store.ready && store.reportStale" class="aq-stale">
          成绩或培养方案已变化，上次审核结果已过期。
          <button type="button" class="aq-link cursor-interaction" @click="goAudit">查看毕业审核</button>
        </p>
        <router-view v-if="mounted && store.ready && (store.hasImportedData || route.name === 'personal')" />
        <p v-else-if="!store.ready && !store.loading" class="aq-identity">档案没有加载成功，请刷新页面。</p>
        <footer class="aq-footer">
          <span v-if="route.name === 'overview' && store.hasImportedData">数据更新于 {{ store.recordsUpdatedAt }}</span>
          <span class="aq-reference-note">模拟审核结果仅供参考</span>
        </footer>
      </main>
    </div>
    <ImportGradesDialog v-if="mounted" />
    <el-dialog v-if="mounted" v-model="welcomeOpen" title="欢迎使用学业审核助手！" width="min(420px, calc(100vw - 32px))" align-center append-to="#academic-clarity" class="aq-welcome-dialog">
      <p class="aq-welcome-copy">点<button type="button" class="aq-welcome-link" @click="startImport">此</button>导入您的专业培养方案和成绩表</p>
    </el-dialog>
  </div>
</template>

<style>
#academic-clarity .aq-reference-note { margin-left: auto; text-align: right; }
#academic-clarity .aq-content.is-flush > .aq-footer { margin: 16px 24px 18px; }
#academic-clarity .aq-welcome-dialog { border-radius: 12px; padding: 24px; }
#academic-clarity .aq-welcome-dialog .el-dialog__header { padding-bottom: 12px; }
#academic-clarity .aq-welcome-dialog .el-dialog__title { color: var(--aq-text); font-size: 18px; font-weight: 500; }
#academic-clarity .aq-welcome-copy { color: var(--aq-subtle); line-height: 1.9; }
#academic-clarity .aq-welcome-link { border: 0; padding: 0 2px; background: transparent; color: var(--aq-blue); font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
</style>
