<script setup lang="ts">
import SideNavItem from './SideNavItem.vue'
import { useAcademicStore } from '@/stores/academic'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

const store = useAcademicStore()
const route = useRoute()
const navigation = ref<HTMLElement | null>(null)
const indicator = ref<{ x: number; y: number; width: number; height: number } | null>(null)
let resizeObserver: ResizeObserver | undefined

const indicatorStyle = computed(() => indicator.value ? {
  transform: `translate3d(${indicator.value.x}px, ${indicator.value.y}px, 0)`,
  width: `${indicator.value.width}px`, height: `${indicator.value.height}px`,
} : undefined)

function updateIndicator() {
  const active = navigation.value?.querySelector<HTMLElement>('.aq-nav-current')
  indicator.value = active ? { x: active.offsetLeft, y: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight } : null
}

watch([() => route.path, () => store.hasImportedData], updateIndicator, { flush: 'post' })
onMounted(() => {
  updateIndicator()
  resizeObserver = new ResizeObserver(updateIndicator)
  if (navigation.value) resizeObserver.observe(navigation.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <div class="aq-brand">
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"></path><path d="M22 10v6"></path><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"></path></svg>
    <span>学业审核助手</span>
  </div>
  <div ref="navigation" class="aq-navigation">
    <span v-if="indicator" class="aq-nav-indicator" :style="indicatorStyle" aria-hidden="true" />
    <SideNavItem to="/overview" :disabled="!store.hasImportedData">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"></rect><rect width="7" height="5" x="14" y="3" rx="1"></rect><rect width="7" height="9" x="14" y="12" rx="1"></rect><rect width="7" height="5" x="3" y="16" rx="1"></rect></svg>
      学业概览
    </SideNavItem>
    <SideNavItem to="/records" :disabled="!store.hasImportedData">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"></path><path d="M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z"></path><path d="M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1"></path></svg>
      学业档案
    </SideNavItem>
    <SideNavItem to="/curriculum" :disabled="!store.hasImportedData">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v14"></path><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"></path></svg>
      培养方案
    </SideNavItem>
    <SideNavItem to="/audit" :disabled="!store.hasImportedData">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 5h8"></path><path d="M13 12h8"></path><path d="M13 19h8"></path><path d="m3 17 2 2 4-4"></path><path d="m3 7 2 2 4-4"></path></svg>
      毕业审核
    </SideNavItem>
    <SideNavItem to="/personal">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
          档案导入
    </SideNavItem>
  </div>
</template>
