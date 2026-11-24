<script setup lang="ts">
import CurriculumTree from '@/components/curriculum/CurriculumTree.vue'
import RequirementDetail from '@/components/curriculum/RequirementDetail.vue'
import PlanForm from '@/components/PlanForm.vue'
import PlanManageDrawer from '@/components/PlanManageDrawer.vue'
import PlanUploadDialog from '@/components/PlanUploadDialog.vue'
import { candidateCourseMappings } from '@/mocks/snapshotData'
import { useAcademicStore } from '@/stores/academic'
import type { CourseAttempt, CurriculumPlan, PlanCourse } from '@/types'
import { cloneData } from '@/utils/clone'
import {
  ancestorIds,
  categoryTitle,
  descendantCategoryIds,
  evidenceLines,
  formatCredit,
} from '@/utils/curriculumPlan'
import { formatScore, planVersionLabel, queryText, recognitionLabel } from '@/utils/format'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

type DialogKind = 'source' | 'applicability' | 'evidence' | 'course'

const store = useAcademicStore()
const route = useRoute()
const browsingId = ref('')
const selectedId = ref(queryText(route.query.category) || 'professional_core')
const expandedIds = ref(['major', 'classroom', 'professional_elective', 'direction'])
const mobileTreeOpen = ref(false)
const listReset = ref(0)
const uploadOpen = ref(false)
const manageOpen = ref(false)
const editorOpen = ref(false)
const editingPlan = ref<CurriculumPlan | null>(null)
const dialogKind = ref<DialogKind | null>(null)
const activeCourse = ref<PlanCourse | null>(null)
const detailDialog = ref<HTMLDialogElement | null>(null)
const managerDialog = ref<HTMLDialogElement | null>(null)

const browsingPlan = computed(() => store.plans.find((plan) => plan.id === browsingId.value) ?? null)
const categories = computed(() => browsingPlan.value?.categories ?? [])
const selectedCategory = computed(() => categories.value.find((category) => category.id === selectedId.value) ?? null)
const branchIds = computed(() => categories.value.filter((category) => categories.value.some((child) => child.parentId === category.id)).map((category) => category.id))
const allExpanded = computed(() => branchIds.value.length > 0 && branchIds.value.every((id) => expandedIds.value.includes(id)))

const scopedCourses = computed(() => {
  const plan = browsingPlan.value
  const category = selectedCategory.value
  if (!plan || !category) return []
  const ids = new Set(descendantCategoryIds(plan.categories, category.id))
  return plan.courses.filter((course) => ids.has(course.categoryId))
})

const versionLine = computed(() => {
  const plan = browsingPlan.value
  if (!plan) return ''
  const kind = plan.status === 'draft' ? '草稿' : plan.id === 'source-current-plan' ? '演示方案' : '已确认'
  return `${planVersionLabel(plan.version)} · ${kind}`
})

const updateLine = computed(() => {
  const value = browsingPlan.value?.updatedAt ?? ''
  const date = value.match(/^(\d{4}-\d{2}-\d{2})/)
  return `更新于 ${date?.[1] ?? value}`
})

const snapshotDate = computed(() => {
  const value = store.recordsUpdatedAt || browsingPlan.value?.updatedAt || ''
  return value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? value
})

const sourceLines = computed(() => {
  const plan = browsingPlan.value
  if (store.personalMode) return [plan?.note ?? '由个人文件导入', '分类学分根据当前档案试算；课程抵认及通识选修细则仍需人工核对。']
  const classroom = plan?.categories.find((category) => category.id === 'classroom')
  const practical = plan?.categories.find((category) => category.id === 'practical')
  const children = plan?.categories.filter((category) => category.parentId === 'classroom') ?? []
  const sum = children.reduce((total, category) => total + (category.requiredCredits ?? 0), 0)
  const diff = classroom ? Math.round(Math.abs((classroom.requiredCredits ?? 0) - sum) * 10) / 10 : 8
  const updated = store.recordsUpdatedAt || plan?.updatedAt || '匿名学业快照'
  return [
    `修读数据来自${updated}的匿名学业快照。`,
    `要求总学分${plan?.totalRequiredCredits ?? '—'}：课堂教学${formatCredit(classroom?.requiredCredits)}，实践教学${formatCredit(practical?.requiredCredits)}。`,
    '当前没有上传完整的正式培养方案原文。',
    `课堂教学直属子类要求合计与父节点相差${diff}学分，保留源值并待核实。`,
    `专业、${planVersionLabel(plan?.version)}方案和${store.student?.enrollmentYear ?? '—'}级档案适用关系包含演示设定。`,
  ]
})

const applicabilityLines = computed(() => {
  const plan = browsingPlan.value
  if (store.personalMode) return [`当前档案：${store.student?.name ?? '—'}`, `方案：${plan?.name ?? '—'}（${planVersionLabel(plan?.version)}版）`, '正式适用与课程抵认由学校确认。']
  const student = store.student
  return [
    `匿名档案：${student?.name ?? '—'}，${student?.enrollmentYear ?? '—'}级。`,
    `演示方案默认适用年级：${plan?.applicableYear || '—'}级。`,
    `本例通过演示指定关系展示${planVersionLabel(plan?.version)}方案。`,
    '实际适用性尚未核实，不能由展示版本推断正式认定。',
  ]
})

const evidenceItems = computed(() => {
  const category = selectedCategory.value
  if (!category) return []
  if (store.personalMode) return [`${category.name}：要求 ${formatCredit(category.requiredCredits)} 学分，已计入 ${formatCredit(category.sourceEarnedCredits)} 学分。`, '数据来自当前导入的个人档案；课程抵认仍需学校确认。']
  return evidenceLines(category, categories.value, snapshotDate.value)
})

const dialogTitle = computed(() => {
  if (dialogKind.value === 'source') return '方案来源'
  if (dialogKind.value === 'applicability') return '当前档案与方案适用关系'
  if (dialogKind.value === 'evidence') return `规则依据 · ${selectedCategory.value ? categoryTitle(selectedCategory.value) : ''}`
  if (dialogKind.value === 'course') return activeCourse.value?.name ?? '课程详情'
  return '方案详情'
})

const mappingReason = computed(() => {
  const course = activeCourse.value
  if (!course) return ''
  const risks = (store.report?.risks ?? []).filter((risk) => risk.id.startsWith('map-'))
  const items = risks.length > 0
    ? risks.map((risk) => ({
        codes: risk.relatedLabel.split('、').map((code) => code.trim()).filter(Boolean),
        reason: risk.reason,
      }))
    : candidateCourseMappings().map((mapping) => ({
        codes: mapping.courseCodes,
        reason: mapping.reason,
      }))
  return items.find((item) => item.codes.includes(course.code))?.reason ?? ''
})

const courseAttempt = computed(() => attemptFor(activeCourse.value))

const courseFields = computed(() => {
  const course = activeCourse.value
  if (!course) return []
  const attempt = courseAttempt.value
  const group = categories.value.find((category) => category.id === course.categoryId)
  return [
    ['原始学分', String(course.credits)],
    ['所属分组', group ? categoryTitle(group) : '—'],
    ['原始成绩', formatScore(attempt?.grade)],
    ['最大成绩', formatScore(attempt?.maximumGrade)],
    ['补考成绩', formatScore(attempt?.makeupGrade)],
    ['重修成绩', formatScore(attempt?.retakeGrade)],
    ['源课程类别', course.sourceCourseCategory || '未单独标注'],
    ['认定状态', attempt ? recognitionLabel(attempt.recognitionStatus) : '未单独标注'],
  ]
})

watch(
  () => store.selectedPlan?.id,
  (id) => {
    if (id && !browsingId.value) browsingId.value = id
  },
  { immediate: true },
)

watch(
  () => browsingPlan.value?.id,
  () => {
    const plan = browsingPlan.value
    if (!plan) return
    if (!plan.categories.some((category) => category.id === selectedId.value)) {
      selectedId.value = plan.categories.some((category) => category.id === 'professional_core')
        ? 'professional_core'
        : plan.categories[0]?.id ?? ''
    }
    expandFor(selectedId.value)
  },
  { immediate: true },
)

watch(
  () => route.query,
  () => {
    const planId = queryText(route.query.plan)
    const category = queryText(route.query.category)
    const ruleId = queryText(route.query.rule)
    if (planId && store.plans.some((plan) => plan.id === planId)) browsingId.value = planId
    const plan = store.plans.find((item) => item.id === (planId || browsingId.value)) ?? browsingPlan.value
    if (category && plan?.categories.some((item) => item.id === category)) selectCategory(category)
    if (!plan || !ruleId) return
    const rule = plan.rules.find((item) => item.id === ruleId)
    if (!rule) return
    if (plan.categories.some((item) => item.id === rule.categoryId)) selectCategory(rule.categoryId)
    void openDialog('evidence')
  },
  { immediate: true, flush: 'post' },
)

function expandFor(id: string) {
  const plan = browsingPlan.value
  if (!plan) return
  const next = new Set(expandedIds.value)
  for (const ancestor of ancestorIds(plan.categories, id)) next.add(ancestor)
  if (plan.categories.some((category) => category.parentId === id)) next.add(id)
  expandedIds.value = [...next]
}

function selectCategory(id: string) {
  const plan = browsingPlan.value
  if (plan && !plan.categories.some((category) => category.id === id)) return
  selectedId.value = id
  expandFor(id)
  listReset.value += 1
}

function toggleBranch(id: string) {
  const next = new Set(expandedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedIds.value = [...next]
}

function toggleAll() {
  if (allExpanded.value) {
    expandedIds.value = ancestorIds(categories.value, selectedId.value)
    return
  }
  expandedIds.value = [...new Set([...expandedIds.value, ...branchIds.value])]
}

function toggleMobileTree() {
  mobileTreeOpen.value = !mobileTreeOpen.value
}

function attemptFor(course: PlanCourse | null): CourseAttempt | null {
  if (!course) return null
  return store.attempts.find((attempt) => attempt.id === course.id)
    ?? store.attempts.find((attempt) => attempt.courseCode === course.code)
    ?? null
}

async function openDialog(kind: DialogKind) {
  dialogKind.value = kind
  await nextTick()
  const dialog = detailDialog.value
  if (dialog && !dialog.open) dialog.showModal()
}

function openCourse(course: PlanCourse) {
  activeCourse.value = course
  void openDialog('course')
}

function closeDialog(dialog: HTMLDialogElement | null) {
  dialog?.close()
}

function onBackdrop(event: MouseEvent) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLDialogElement) || event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  const { clientX, clientY } = event
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) dialog.close()
}

function openManager() {
  const dialog = managerDialog.value
  if (dialog && !dialog.open) dialog.showModal()
}

function openUpload() {
  managerDialog.value?.close()
  uploadOpen.value = true
}

function openManage() {
  managerDialog.value?.close()
  manageOpen.value = true
}

function openEditor(planId: string) {
  const plan = store.plans.find((item) => item.id === planId)
  if (!plan || plan.status !== 'draft') return
  browsingId.value = planId
  editingPlan.value = cloneData(plan)
  editorOpen.value = true
  manageOpen.value = false
  managerDialog.value?.close()
}

async function createDraft() {
  if (!browsingPlan.value) return
  managerDialog.value?.close()
  try {
    const createdId = await store.createDraft(browsingPlan.value.id)
    openEditor(createdId)
  } catch {
    return
  }
}

async function onPlanSubmit(payload: { plan: CurriculumPlan; confirm: boolean; makeCurrent: boolean }) {
  try {
    await store.commitPlan(payload.plan, { confirm: payload.confirm, makeCurrent: payload.makeCurrent })
  } catch {
    return
  }
  browsingId.value = payload.plan.id
  uploadOpen.value = false
  editorOpen.value = false
}

function courseStatusLine(course: PlanCourse) {
  const labels: Record<string, string> = {
    passed: '已通过',
    failed: '未通过',
    not_taken: '未修',
    studying: '在修',
  }
  const status = course.studyStatus ? labels[course.studyStatus] ?? course.studyStatus : '—'
  return `${course.code} · ${status}`
}
</script>

<template>
  <div id="curriculum-plan-hierarchy">
    <main class="cp-main">
      <div class="cp-heading">
        <div>
          <h1>培养方案</h1>
          <p class="cp-subtitle">按课程类别查看学分要求和修读情况</p>
        </div>
        <div class="cp-actions">
          <button type="button" class="cp-button cursor-interaction" @click="openDialog('source')">查看来源</button>
          <button v-if="!store.personalMode" type="button" class="cp-button cursor-interaction" @click="openManager">方案管理</button>
        </div>
      </div>

      <section v-if="browsingPlan" class="cp-planbar" aria-label="当前培养方案">
        <div>
          <p class="cp-plan-name">{{ browsingPlan.name }}</p>
          <div class="cp-plan-meta">
            <span>{{ versionLine }}</span>
            <span>{{ updateLine }}</span>
            <button type="button" class="cp-link cursor-interaction" @click="openDialog('applicability')">适用关系</button>
          </div>
        </div>
        <div class="cp-plan-total">
          <p>要求总学分</p>
          <strong>{{ browsingPlan.totalRequiredCredits }}</strong><span>学分</span>
        </div>
      </section>

      <div v-if="browsingPlan && selectedCategory" class="cp-layout">
        <aside class="cp-tree-card" :data-mobile-open="mobileTreeOpen ? 'true' : 'false'" aria-label="课程类别目录">
          <div class="cp-tree-head">
            <div class="cp-tree-heading">
              <h2>课程类别</h2>
              <button id="cp-expand-all" type="button" class="cp-link cursor-interaction" @click="toggleAll">
                {{ allExpanded ? '收起其他' : '展开全部' }}
              </button>
              <button
                type="button"
                class="cp-link cp-mobile-tree cursor-interaction"
                aria-controls="cp-tree"
                :aria-expanded="mobileTreeOpen ? 'true' : 'false'"
                @click="toggleMobileTree"
              >
                {{ mobileTreeOpen ? '收起目录' : '展开目录' }}
              </button>
            </div>
            <p>右侧数字为要求学分</p>
          </div>
          <nav id="cp-tree" class="cp-tree-content" aria-label="培养方案分组">
            <CurriculumTree
              :categories="categories"
              :selected-id="selectedId"
              :expanded-ids="expandedIds"
              @select="selectCategory"
              @toggle="toggleBranch"
            />
          </nav>
        </aside>
        <RequirementDetail
          :category="selectedCategory"
          :categories="categories"
          :courses="scopedCourses"
          :reset-key="listReset"
          @select="selectCategory"
          @open-course="openCourse"
          @open-evidence="openDialog('evidence')"
        />
      </div>
      <p class="cp-footer">修读情况对应匿名学业快照 · 点击课程名称查看详情</p>
    </main>

    <dialog ref="detailDialog" class="cp-dialog" aria-labelledby="cp-dialog-title" @click="onBackdrop" @close="dialogKind = null">
      <div class="cp-dialog-head">
        <h2 id="cp-dialog-title">{{ dialogTitle }}</h2>
        <button type="button" class="cp-dialog-close cursor-interaction" @click="closeDialog(detailDialog)">关闭</button>
      </div>
      <div class="cp-dialog-body">
        <ul v-if="dialogKind === 'source'">
          <li v-for="line in sourceLines" :key="line">{{ line }}</li>
        </ul>
        <ul v-else-if="dialogKind === 'applicability'">
          <li v-for="line in applicabilityLines" :key="line">{{ line }}</li>
        </ul>
        <ul v-else-if="dialogKind === 'evidence'">
          <li v-for="line in evidenceItems" :key="line">{{ line }}</li>
        </ul>
        <template v-else-if="dialogKind === 'course' && activeCourse">
          <p>{{ courseStatusLine(activeCourse) }}</p>
          <dl class="cp-dialog-grid">
            <div v-for="field in courseFields" :key="field[0]">
              <dt>{{ field[0] }}</dt>
              <dd>{{ field[1] }}</dd>
            </div>
          </dl>
          <p v-if="mappingReason" class="cp-mapping">课程对应待核实：{{ mappingReason }}</p>
        </template>
      </div>
      <div class="cp-dialog-footer">
        <button type="button" class="cp-button cursor-interaction" @click="closeDialog(detailDialog)">完成</button>
      </div>
    </dialog>

    <dialog ref="managerDialog" class="cp-dialog" aria-labelledby="cp-manager-title" @click="onBackdrop">
      <div class="cp-dialog-head">
        <h2 id="cp-manager-title">方案管理</h2>
        <button type="button" class="cp-dialog-close cursor-interaction" @click="closeDialog(managerDialog)">关闭</button>
      </div>
      <div class="cp-dialog-body">
        <p v-if="browsingPlan">当前方案：{{ browsingPlan.name }} · {{ planVersionLabel(browsingPlan.version) }}{{ browsingPlan.status === 'draft' ? '（草稿）' : '' }}</p>
        <p>上传、切换版本和创建草稿都写入本机已有方案。确认后的版本才会用于审核。</p>
        <button type="button" class="cp-link cursor-interaction" @click="openManage">管理全部版本</button>
      </div>
      <div class="cp-dialog-footer">
        <button v-if="browsingPlan?.status === 'draft'" type="button" class="cp-button cursor-interaction" @click="openEditor(browsingPlan.id)">编辑草稿</button>
        <button type="button" class="cp-button cursor-interaction" @click="createDraft">基于此版本创建草稿</button>
        <button type="button" class="cp-button cp-primary cursor-interaction" @click="openUpload">上传方案</button>
      </div>
    </dialog>
  </div>

  <PlanUploadDialog v-model="uploadOpen" @submit="onPlanSubmit" />
  <PlanManageDrawer v-model="manageOpen" @browse="browsingId = $event" @edit="openEditor" />
  <el-dialog v-model="editorOpen" title="编辑草稿" width="96%" append-to-body>
    <PlanForm v-if="editingPlan" :source="editingPlan" :submitting="store.loading" @submit="onPlanSubmit" />
  </el-dialog>
</template>
