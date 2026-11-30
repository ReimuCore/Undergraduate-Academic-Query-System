<script setup lang="ts">
import { computed } from 'vue'
import type { CurriculumPlan } from '@/types'
const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; submit: [payload: { plan: CurriculumPlan; confirm: boolean; makeCurrent: boolean }] }>()
const visible = computed({ get: () => props.modelValue, set: value => emit('update:modelValue', value) })
</script>
<template>
  <el-dialog v-model="visible" title="导入培养方案" width="min(520px, 94vw)">
    <p>请在档案导入中上传培养方案和成绩单，校对后保存。</p>
    <router-link to="/personal" @click="visible = false">前往档案导入</router-link>
  </el-dialog>
</template>
