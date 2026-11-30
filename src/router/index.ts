import { createRouter, createWebHistory } from 'vue-router'
import AppLayout from '@/layouts/AppLayout.vue'
import { useAcademicStore } from '@/stores/academic'

declare module 'vue-router' {
  interface RouteMeta {
    title: string
  }
}

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior() {
    return { top: 0 }
  },
  routes: [
    {
      path: '/',
      component: AppLayout,
      children: [
        { path: '', redirect: '/overview' },
        {
          path: 'personal',
          name: 'personal',
          component: () => import('@/views/PersonalView.vue'),
          meta: { title: '档案导入' },
        },
        {
          path: 'overview',
          name: 'overview',
          component: () => import('@/views/OverviewView.vue'),
          meta: { title: '学业概览' },
        },
        {
          path: 'records',
          name: 'records',
          component: () => import('@/views/RecordsView.vue'),
          meta: { title: '学业档案' },
        },
        {
          path: 'curriculum',
          name: 'curriculum',
          component: () => import('@/views/CurriculumView.vue'),
          meta: { title: '培养方案' },
        },
        {
          path: 'audit',
          name: 'audit',
          component: () => import('@/views/AuditView.vue'),
          meta: { title: '毕业审核' },
        },
      ],
    },
  ],
})

router.beforeEach(async (to) => {
  const store = useAcademicStore()
  if (!store.ready) await store.init()
  if (store.ready && !store.hasImportedData && to.name !== 'personal') {
    return { name: 'personal', replace: true }
  }
})

router.afterEach((to) => {
  const title = to.meta.title || '学业审核助手'
  document.title = `${title} · 学业审核助手`
})

export default router
