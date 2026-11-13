<script setup lang="ts">
import type { CourseCategory } from '@/types'
import { ancestorIds, formatCredit, treeLabel } from '@/utils/curriculumPlan'
import { computed } from 'vue'
import CurriculumTreeNode from './CurriculumTreeNode.vue'

const props = defineProps<{
  categories: CourseCategory[]
  selectedId: string
  expandedIds: string[]
}>()

defineEmits<{
  select: [id: string]
  toggle: [id: string]
}>()

const roots = computed(() => props.categories.filter((category) => !category.parentId))
const ancestors = computed(() => ancestorIds(props.categories, props.selectedId))

function label(category: CourseCategory) {
  return treeLabel(category)
}

function credit(category: CourseCategory) {
  return category.showCreditValues === true ? formatCredit(category.requiredCredits) : ''
}
</script>

<template>
  <ul class="cp-tree-list">
    <CurriculumTreeNode
      v-for="category in roots"
      :key="category.id"
      :category="category"
      :categories="categories"
      :selected-id="selectedId"
      :ancestor-ids="ancestors"
      :expanded-ids="expandedIds"
      :label="label"
      :credit="credit"
      @select="$emit('select', $event)"
      @toggle="$emit('toggle', $event)"
    />
  </ul>
</template>
