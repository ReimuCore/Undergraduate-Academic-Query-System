<script setup lang="ts">
import type { CourseKind, CurriculumPlan } from '@/types'
import { courseKindLabel } from '@/utils/format'
import { createId } from '@/utils/id'
import { cloneData } from '@/utils/clone'
import { syncPlanTotals, validatePlan } from '@/utils/validate'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  source: CurriculumPlan
  submitting: boolean
}>()

const emit = defineEmits<{
  submit: [payload: { plan: CurriculumPlan; confirm: boolean; makeCurrent: boolean }]
}>()

const draft = ref<CurriculumPlan>(cloneData(props.source))
const errors = ref<string[]>([])
const makeCurrent = ref(false)

watch(
  () => props.source,
  (value) => {
    draft.value = cloneData(value)
    errors.value = []
  },
)

const totalCredits = computed(() =>
  draft.value.categories
    .filter((category) => category.countsTowardTotal)
    .reduce((sum, category) => sum + (category.requiredCredits ?? 0), 0),
)

function courseLocked(courseId: string) {
  return draft.value.rules.some((rule) => rule.courseIds.includes(courseId))
}

function addCourse() {
  const categoryId = draft.value.categories.find((category) => category.countsTowardTotal)?.id ?? ''
  draft.value.courses.push({
    id: createId('pc'),
    code: '',
    name: '',
    credits: 2,
    suggestedSemester: '第6学期',
    courseType: 'elective',
    categoryId,
    groupId: null,
  })
}

function removeCourse(courseId: string) {
  if (courseLocked(courseId)) return
  draft.value.courses = draft.value.courses.filter((course) => course.id !== courseId)
}

function groupsOf(categoryId: string) {
  return draft.value.groups.filter((group) => group.categoryId === categoryId)
}

function submit(confirm: boolean) {
  const plan = cloneData(draft.value)
  syncPlanTotals(plan)
  errors.value = validatePlan(plan)
  if (errors.value.length > 0) return
  emit('submit', { plan, confirm, makeCurrent: confirm && makeCurrent.value })
}

const courseTypes: CourseKind[] = ['required', 'elective']
</script>

<template>
  <div class="plan-form">
    <el-alert v-if="errors.length" type="error" show-icon :closable="false" :title="errors.join('；')" />
    <el-form label-position="top">
      <div class="grid">
        <el-form-item label="方案名称" required>
          <el-input v-model="draft.name" />
        </el-form-item>
        <el-form-item label="专业" required>
          <el-input v-model="draft.major" />
        </el-form-item>
        <el-form-item label="适用年级" required>
          <el-input v-model="draft.applicableYear" />
        </el-form-item>
        <el-form-item label="版本" required>
          <el-input v-model="draft.version" />
        </el-form-item>
      </div>
      <el-form-item label="方案说明">
        <el-input v-model="draft.note" type="textarea" :rows="2" />
      </el-form-item>
      <p class="total">计入毕业要求的类别学分之和：<strong>{{ totalCredits }}</strong></p>
      <h3>课程类别</h3>
      <div v-for="category in draft.categories" :key="category.id" class="category-edit">
        <strong>{{ category.name }}</strong>
        <el-input-number
          v-if="category.countsTowardTotal"
          v-model="category.requiredCredits"
          :min="0"
          :step="1"
        />
        <span v-else class="muted">不计入总学分</span>
        <el-input v-model="category.description" type="textarea" :rows="2" />
      </div>
      <h3>毕业规则</h3>
      <div v-for="rule in draft.rules" :key="rule.id" class="category-edit">
        <strong>{{ rule.name }}</strong>
        <el-input-number v-if="rule.type === 'min_courses'" v-model="rule.requiredValue" :min="1" />
        <span v-else-if="rule.type === 'unsupported'" class="muted">演示计算器未支持，确认后仍保持待确认</span>
        <span v-else class="muted">最低学分随类别要求自动同步</span>
        <el-input v-model="rule.description" type="textarea" :rows="2" />
        <el-input v-if="rule.type === 'unsupported'" v-model="rule.unsupportedReason" type="textarea" :rows="2" />
      </div>
      <div class="course-head">
        <h3>课程</h3>
        <el-button @click="addCourse">新增课程</el-button>
      </div>
      <div class="table-scroll">
        <el-table :data="draft.courses" max-height="360" style="min-width: 860px">
          <el-table-column label="代码" width="130">
            <template #default="{ row }">
              <el-input v-model="row.code" />
            </template>
          </el-table-column>
          <el-table-column label="名称" min-width="160">
            <template #default="{ row }">
              <el-input v-model="row.name" />
            </template>
          </el-table-column>
          <el-table-column label="学分" width="120">
            <template #default="{ row }">
              <el-input-number v-model="row.credits" :min="0.5" :step="0.5" controls-position="right" />
            </template>
          </el-table-column>
          <el-table-column label="建议学期" width="120">
            <template #default="{ row }">
              <el-input v-model="row.suggestedSemester" />
            </template>
          </el-table-column>
          <el-table-column label="性质" width="110">
            <template #default="{ row }">
              <el-select v-model="row.courseType">
                <el-option v-for="item in courseTypes" :key="item" :label="courseKindLabel(item)" :value="item" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="类别" width="150">
            <template #default="{ row }">
              <el-select v-model="row.categoryId">
                <el-option v-for="category in draft.categories" :key="category.id" :label="category.name" :value="category.id" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="分组" width="150">
            <template #default="{ row }">
              <el-select v-model="row.groupId" clearable placeholder="无">
                <el-option v-for="group in groupsOf(row.categoryId)" :key="group.id" :label="group.name" :value="group.id" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="90">
            <template #default="{ row }">
              <el-button link type="danger" :disabled="courseLocked(row.id)" @click="removeCourse(row.id)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <el-checkbox v-model="makeCurrent">确认后设为当前审核方案</el-checkbox>
    </el-form>
    <div class="form-actions">
      <el-button :loading="submitting" @click="submit(false)">保存草稿</el-button>
      <el-button type="primary" :loading="submitting" @click="submit(true)">确认并生成方案版本</el-button>
    </div>
  </div>
</template>

<style scoped>
.plan-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 16px;
}

.total {
  margin: 0;
}

.category-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 0;
  border-top: 1px solid var(--app-border);
}

.course-head,
.form-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

h3 {
  margin: 8px 0;
  font-size: 15px;
}

.muted {
  color: var(--app-text-secondary);
}

@media (max-width: 640px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
