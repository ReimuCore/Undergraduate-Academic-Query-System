<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref } from 'vue'
import { auditProfile } from '@/personal/audit'
import { assignRecords, parseGradeFile, parsePlanFile } from '@/personal/parseFiles'
import { loadProfiles, removeProfile, saveProfile, selectProfile, selectedProfileId } from '@/personal/storage'
import { useAcademicStore } from '@/stores/academic'
import type { PersonalProfile, PersonalRecord } from '@/personal/types'

const profiles = ref(loadProfiles())
const academicStore = useAcademicStore()
const activeId = ref(selectedProfileId())
const active = computed(() => profiles.value.find((profile) => profile.id === activeId.value) ?? profiles.value[0]!)
const result = computed(() => auditProfile(active.value))
const planFile = ref<File | null>(null)
const gradeFile = ref<File | null>(null)
const label = ref('我的学业档案')
const tourismOverride = ref(true)
const parsing = ref(false)
const draft = ref<PersonalProfile | null>(null)
const draftReview = computed(() => draft.value?.records.filter((record) => !record.categoryId || record.assignmentSource === 'manual') ?? [])
const activeReview = computed(() => active.value.records.filter((record) => !record.categoryId || record.assignmentSource === 'manual'))

function choosePlan(event: Event) {
  planFile.value = (event.target as HTMLInputElement).files?.[0] ?? null
  draft.value = null
}

function chooseGrades(event: Event) {
  gradeFile.value = (event.target as HTMLInputElement).files?.[0] ?? null
  draft.value = null
}

async function previewImport() {
  if (!planFile.value || !gradeFile.value) {
    ElMessage.warning('请先选择培养方案和成绩单')
    return
  }
  parsing.value = true
  try {
    const [plan, raw] = await Promise.all([parsePlanFile(planFile.value), parseGradeFile(gradeFile.value)])
    draft.value = {
      id: crypto.randomUUID(),
      label: label.value.trim() || '我的学业档案',
      plan,
      records: assignRecords(raw, plan, tourismOverride.value),
      sourceGrades: gradeFile.value.name,
      isDemo: false,
    }
    ElMessage.success('解析完成，请核对课程对应后保存')
  } catch (error) {
    draft.value = null
    ElMessage.error(error instanceof Error ? error.message : '文件解析失败')
  } finally {
    parsing.value = false
  }
}

function applyMapping(profile: PersonalProfile, code: string, categoryId: string, planCode: string | null = null) {
  const course = planCode ? profile.plan.courses.find((item) => item.code === planCode) : null
  profile.records = profile.records.map((record) => record.code === code ? {
    ...record,
    categoryId: course?.categoryId ?? (categoryId || null),
    matchedPlanCode: course?.code ?? null,
    assignmentSource: course || categoryId ? 'manual' : null,
  } : record)
}

function changeDraftCategory(code: string, categoryId: string) {
  if (draft.value) applyMapping(draft.value, code, categoryId)
}

function changeDraftCourse(code: string, planCode: string) {
  if (draft.value) applyMapping(draft.value, code, '', planCode || null)
}

function changeActiveCategory(code: string, categoryId: string) {
  if (active.value.isDemo) return
  applyMapping(active.value, code, categoryId)
  persistActive()
}

function changeActiveCourse(code: string, planCode: string) {
  if (active.value.isDemo) return
  applyMapping(active.value, code, '', planCode || null)
  persistActive()
}

function persistActive() {
  try {
    saveProfile(active.value)
    profiles.value = loadProfiles()
    void academicStore.init()
  } catch {
    ElMessage.error('浏览器本地存储写入失败')
  }
}

function saveDraft() {
  if (!draft.value) return
  try {
    saveProfile(draft.value)
    activeId.value = draft.value.id
    profiles.value = loadProfiles()
    draft.value = null
    void academicStore.init()
    ElMessage.success('个人档案已保存在本机浏览器')
  } catch {
    ElMessage.error('浏览器本地存储写入失败，档案未保存')
  }
}

function switchProfile(id: string) {
  activeId.value = id
  selectProfile(id)
  void academicStore.init()
}

async function deleteActive() {
  if (active.value.isDemo) return
  try {
    await ElMessageBox.confirm('将删除此浏览器中保存的该学生档案。', '删除档案', { type: 'warning' })
    removeProfile(active.value.id)
    profiles.value = loadProfiles()
    activeId.value = 'demo-a'
    void academicStore.init()
  } catch {
    return
  }
}

function uniqueRecords(records: PersonalRecord[]) {
  return records.filter((record, index) => records.findIndex((item) => item.code === record.code) === index)
}

const reviewDraft = computed(() => uniqueRecords(draftReview.value))
const reviewActive = computed(() => uniqueRecords(activeReview.value))
</script>

<template>
  <div class="personal-page">
    <div class="personal-heading">
      <div>
        <h1>个人学业分析</h1>
        <p>导入自己的培养方案和成绩单，核对课程对应后查看学分差距。</p>
      </div>
      <span class="personal-note">文件在浏览器内解析，档案只保存在本机</span>
    </div>

    <section class="personal-panel">
      <div class="personal-row">
        <h2>选择档案</h2>
        <el-select :model-value="activeId" aria-label="选择学生档案" style="width: 220px" @change="switchProfile">
          <el-option v-for="profile in profiles" :key="profile.id" :label="profile.label" :value="profile.id" />
        </el-select>
        <el-button v-if="!active.isDemo" text type="danger" @click="deleteActive">删除此档案</el-button>
      </div>
      <p class="personal-muted">演示学生甲、乙使用虚构身份；导入的个人档案互相独立。</p>
    </section>

    <section class="personal-panel">
      <h2>导入个人文件</h2>
      <div class="personal-import-grid">
        <label>档案名称 <el-input v-model="label" maxlength="40" placeholder="例如：我的学业档案" /></label>
        <label>培养方案（Word .docx） <input type="file" accept=".docx" @change="choosePlan" /></label>
        <label>成绩单（Excel .xlsx） <input type="file" accept=".xlsx" @change="chooseGrades" /></label>
      </div>
      <el-checkbox v-model="tourismOverride">将大一 8 门旅游管理课程按教师认定口径计入个性化课程（全部已通过学分计入总学分）</el-checkbox>
      <p class="personal-muted">当前支持这两份样例的表格格式；其他学校或版式会提示无法解析。正式认定仍以学校审核为准。</p>
      <el-button type="primary" :loading="parsing" @click="previewImport">解析并预览</el-button>
    </section>

    <section v-if="draft" class="personal-panel">
      <h2>导入预览</h2>
      <p>{{ draft.plan.name }}（{{ draft.plan.version }}版） · 毕业要求 {{ draft.plan.totalRequiredCredits }} 学分 · 课程目录 {{ draft.plan.courses.length }} 门 · 成绩记录 {{ draft.records.length }} 条</p>
      <p class="personal-muted">自动按课程代码对应；旅游管理课程使用上方选择的个人认定口径。未对应的课程暂不计入，可在下表手动指定类别或方案课程。</p>
      <el-table v-if="reviewDraft.length" :data="reviewDraft" max-height="300" class="personal-table">
        <el-table-column prop="code" label="课程代码" width="120" />
        <el-table-column prop="name" label="课程名称" min-width="170" />
        <el-table-column prop="sourceCategory" label="成绩单类别" width="130" />
        <el-table-column label="计入类别" min-width="160">
          <template #default="{ row }">
            <el-select :model-value="row.categoryId ?? ''" filterable @change="(value: string) => changeDraftCategory(row.code, value)">
              <el-option label="待核实" value="" />
              <el-option v-for="category in draft.plan.categories" :key="category.id" :label="category.name" :value="category.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="或对应方案课程" min-width="190">
          <template #default="{ row }">
            <el-select :model-value="row.matchedPlanCode ?? ''" filterable @change="(value: string) => changeDraftCourse(row.code, value)">
              <el-option label="不指定" value="" />
              <el-option v-for="course in draft.plan.courses" :key="course.code" :label="`${course.code} ${course.name}`" :value="course.code" />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
      <el-button type="primary" @click="saveDraft">确认并保存档案</el-button>
    </section>

    <section class="personal-panel">
      <h2>{{ active.label }} · 学分概览</h2>
      <p class="personal-muted">{{ active.plan.name }}（{{ active.plan.version }}版） · {{ active.isDemo ? '内置模拟数据' : `${active.plan.sourceFile} + ${active.sourceGrades}` }}</p>
      <div class="personal-stats">
        <div><span>已计入</span><strong>{{ result.earnedCredits }}</strong><small>学分</small></div>
        <div><span>毕业要求</span><strong>{{ result.requiredCredits }}</strong><small>学分</small></div>
        <div><span>总学分差额</span><strong>{{ result.missingCredits }}</strong><small>学分</small></div>
        <div><span>待核实对应</span><strong>{{ uniqueRecords(result.pendingMapping).length }}</strong><small>门课</small></div>
      </div>
      <p class="personal-muted">同一课程补考或重修只计一次；已通过且已确认类别的课程计入。类别超过最低要求的学分仍计入总学分。</p>
    </section>

    <section class="personal-panel">
      <h2>培养方案分类要求</h2>
      <el-table :data="result.categories" class="personal-table">
        <el-table-column prop="name" label="类别" min-width="170" />
        <el-table-column prop="earnedCredits" label="已计入" width="90" />
        <el-table-column prop="requiredCredits" label="最低要求" width="90" />
        <el-table-column label="还差" width="100">
          <template #default="{ row }"><strong :class="row.missingCredits > 0 ? 'personal-gap' : 'personal-met'">{{ row.missingCredits }}</strong></template>
        </el-table-column>
      </el-table>
      <p class="personal-muted">通识选修的模块细则无法从这份成绩单单独识别，仍需人工核对。</p>
    </section>

    <section class="personal-panel">
      <h2>尚未确认完成的必修课程（{{ result.missingRequired.length }}）</h2>
      <el-table :data="result.missingRequired" max-height="320" class="personal-table">
        <el-table-column prop="code" label="课程代码" width="120" />
        <el-table-column prop="name" label="课程名称" min-width="180" />
        <el-table-column prop="credits" label="学分" width="80" />
        <el-table-column prop="suggestedTerm" label="建议学期" width="100" />
      </el-table>
      <p class="personal-muted">这里同时包含未修、未通过和课程对应尚未确认的情况，不等同于学校正式毕业审核结果。</p>
    </section>

    <section v-if="result.pendingGrade.length" class="personal-panel">
      <h2>成绩待确认（{{ uniqueRecords(result.pendingGrade).length }}）</h2>
      <el-table :data="uniqueRecords(result.pendingGrade)" max-height="240" class="personal-table">
        <el-table-column prop="code" label="课程代码" width="120" />
        <el-table-column prop="name" label="课程名称" min-width="180" />
        <el-table-column prop="grade" label="成绩" width="100" />
      </el-table>
      <p class="personal-muted">缓考等未确定结果暂不计入已获学分。</p>
    </section>

    <section v-if="!active.isDemo && reviewActive.length" class="personal-panel">
      <h2>课程对应核对（待核实 {{ uniqueRecords(result.pendingMapping).length }} 门）</h2>
      <p class="personal-muted">核实后可手动指定类别或等同的方案课程，也可以改回待核实；修改会立即保存在此浏览器。</p>
      <el-table :data="reviewActive" max-height="300" class="personal-table">
        <el-table-column prop="code" label="课程代码" width="120" />
        <el-table-column prop="name" label="课程名称" min-width="170" />
        <el-table-column label="计入类别" min-width="160">
          <template #default="{ row }">
            <el-select :model-value="row.categoryId ?? ''" filterable @change="(value: string) => changeActiveCategory(row.code, value)">
              <el-option label="待核实" value="" />
              <el-option v-for="category in active.plan.categories" :key="category.id" :label="category.name" :value="category.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="或对应方案课程" min-width="190">
          <template #default="{ row }">
            <el-select :model-value="row.matchedPlanCode ?? ''" filterable @change="(value: string) => changeActiveCourse(row.code, value)">
              <el-option label="不指定" value="" />
              <el-option v-for="course in active.plan.courses" :key="course.code" :label="`${course.code} ${course.name}`" :value="course.code" />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<style scoped>
.personal-page { display: grid; gap: 18px; }
.personal-heading { display: flex; justify-content: space-between; align-items: start; gap: 20px; }
.personal-heading h1 { font-size: 26px; margin-bottom: 5px !important; }
.personal-heading p, .personal-muted { color: var(--aq-subtle); font-size: 13px; }
.personal-note { color: var(--aq-green); font-size: 12px; white-space: nowrap; }
.personal-panel { display: grid; gap: 12px; padding: 20px; background: var(--aq-surface); border: 1px solid var(--aq-border); border-radius: 10px; min-width: 0; }
.personal-panel h2 { font-size: 17px; }
.personal-row { display: flex; align-items: center; gap: 15px; flex-wrap: wrap; }
.personal-import-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
.personal-import-grid label { display: grid; align-content: start; gap: 7px; font-size: 13px; }
.personal-import-grid input[type='file'] { max-width: 100%; font: inherit; }
.personal-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.personal-stats > div { display: grid; gap: 2px; padding: 13px; border-radius: 8px; background: var(--aq-bg); }
.personal-stats span, .personal-stats small { color: var(--aq-subtle); font-size: 12px; }
.personal-stats strong { font-size: 24px; line-height: 1.2; }
.personal-gap { color: var(--aq-orange); }
.personal-met { color: var(--aq-green); }
.personal-table { width: 100%; }
@media (max-width: 700px) {
  .personal-heading { display: grid; }
  .personal-note { white-space: normal; }
  .personal-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .personal-panel { padding: 14px; }
}
</style>
