<script setup lang="ts">
import type { CourseCategory } from '@/types'
import { computed } from 'vue'

const props = defineProps<{
  category: CourseCategory
  categories: CourseCategory[]
  selectedId: string
  ancestorIds: string[]
  expandedIds: string[]
  label: (category: CourseCategory) => string
  credit: (category: CourseCategory) => string
}>()

const emit = defineEmits<{
  select: [id: string]
  toggle: [id: string]
}>()

const children = computed(() => props.categories.filter((item) => item.parentId === props.category.id))
const open = computed(() => props.expandedIds.includes(props.category.id))
const selected = computed(() => props.category.id === props.selectedId)
const ancestor = computed(() => props.ancestorIds.includes(props.category.id))
const title = computed(() => props.label(props.category))
</script>

<template>
  <li :class="{ 'cp-tree-extra': !category.parentId && category.id !== 'major' }">
    <div class="cp-node" :class="{ 'is-selected': selected, 'is-ancestor': ancestor }">
      <button
        v-if="children.length"
        type="button"
        class="cp-toggle cursor-interaction"
        :aria-expanded="open ? 'true' : 'false'"
        :aria-controls="`cp-children-${category.id}`"
        :aria-label="`${open ? '收起' : '展开'}${title}`"
        @click="emit('toggle', category.id)"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
      <span v-else class="cp-leaf-space" aria-hidden="true"></span>
      <button
        type="button"
        class="cp-node-select cursor-interaction"
        :aria-current="selected ? 'true' : undefined"
        @click="emit('select', category.id)"
      >
        <span class="cp-node-title">
          {{ title }}
          <span v-if="category.childOperator === 'OR'" class="cp-tree-tag">二选一</span>
        </span>
        <span class="cp-node-credit">{{ credit(category) }}</span>
      </button>
    </div>
    <div
      v-if="children.length"
      :id="`cp-children-${category.id}`"
      class="cp-collapse"
      :data-open="open ? 'true' : 'false'"
      :inert="open ? undefined : true"
    >
      <div class="cp-collapse-inner">
        <ul class="cp-children">
          <CurriculumTreeNode
            v-for="child in children"
            :key="child.id"
            :category="child"
            :categories="categories"
            :selected-id="selectedId"
            :ancestor-ids="ancestorIds"
            :expanded-ids="expandedIds"
            :label="label"
            :credit="credit"
            @select="emit('select', $event)"
            @toggle="emit('toggle', $event)"
          />
        </ul>
      </div>
    </div>
  </li>
</template>
