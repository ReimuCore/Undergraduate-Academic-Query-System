<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ page: string }>()
const pages: Record<string, { title: string; fields: string[]; columns: string[] }> = {
  overview: { title: '学业概览', fields: ['学生姓名', '专业', '培养方案', '已获学分', '毕业要求学分', '已通过课程均分', '平均学分绩点', '学业进度'], columns: ['课程类别', '已获学分', '要求学分', '状态'] },
  records: { title: '学业档案', fields: ['成绩记录', '已通过课程', '未通过课程', '在修课程'], columns: ['课程代码', '课程名称', '学分', '修读学期', '成绩'] },
  curriculum: { title: '培养方案', fields: ['培养方案名称', '专业', '方案版本', '适用年级', '要求总学分', '课程数量'], columns: ['课程类别', '学分要求', '修读情况'] },
  audit: { title: '毕业审核', fields: ['阶段学分进度', '已获学分', '毕业要求学分', '学分缺口', '审核结论'], columns: ['毕业要求', '当前进度', '审核结果'] },
}
const current = computed(() => pages[props.page] ?? pages.overview!)
</script>

<template>
  <section class="import-empty" :aria-label="current.title + '未导入状态'">
    <header><div><h1>{{ current.title }}</h1><p>请先导入培养方案和成绩单，保存后展示学业数据与审核结果。</p></div><router-link to="/personal" class="import-button">导入培养方案和成绩单</router-link></header>
    <div class="placeholder-grid"><article v-for="field in current.fields" :key="field"><p>{{ field }}</p><strong :aria-label="field + '未导入'">-</strong></article></div>
    <div class="placeholder-table"><table><thead><tr><th v-for="column in current.columns" :key="column">{{ column }}</th></tr></thead><tbody><tr><td v-for="column in current.columns" :key="column">-</td></tr></tbody></table><p>尚未导入数据</p></div>
  </section>
</template>

<style scoped>
.import-empty { padding: 24px; display: grid; gap: 24px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
h1 { margin: 0; font-size: 24px; font-weight: 500; } p { margin: 8px 0 0; color: var(--aq-subtle); font-size: 13px; }
.import-button { border-radius: 6px; padding: 9px 15px; background: var(--aq-blue, #2563eb); color: white; text-decoration: none; font-size: 13px; }
.placeholder-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px; }
article, .placeholder-table { border: 1px solid var(--aq-border); background: var(--aq-surface); border-radius: 8px; padding: 20px; }
article p { margin: 0; } strong { display: block; font-size: 30px; font-weight: 500; margin-top: 18px; }
.placeholder-table { overflow: auto; } table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
th { font-weight: 500; color: var(--aq-subtle); } th, td { padding: 12px; border-bottom: 1px solid var(--aq-border); } td { color: var(--aq-subtle); }
.placeholder-table > p { text-align: center; margin: 22px 0 6px; }
@media(max-width:640px) { .import-empty { padding: 18px 14px; } .placeholder-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
