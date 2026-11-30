<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useAcademicStore } from '@/stores/academic'
import { isImportFile, useImportDraftStore } from '@/stores/importDraft'
import { parseGradeFile, parsePlanFile } from '@/services/imports/parseFiles'
import { assignCourse, createTranscriptState } from '@/services/imports/personalState'
import { adaptStructuredPlan } from '@/services/imports/llmPlan'
import { groupAttempts } from '@/services/transcript'
import { cloneData } from '@/utils/clone'
import type { CourseAttempt } from '@/types'
import StructuredRules from '@/components/curriculum/StructuredRules.vue'
import CourseNameNotice from '@/components/CourseNameNotice.vue'
import { assignableCategories, categoryOptionLabel, confirmCourseNameMatch, inferStudentIdentity } from '@/services/imports/classification'
import { auditCourseRecords } from '@/services/academicAudit'

const store = useAcademicStore()
const imports = useImportDraftStore()
const { name, planFile, gradeFile, parsing, draft, showAll, extraction, parsedRecords, planIndex, branchChoices, confirmedNames } = storeToRefs(imports)
const profileName = ref('')
const renaming = ref(false)
const planInput = ref<HTMLInputElement | null>(null)
const gradeInput = ref<HTMLInputElement | null>(null)
const previewOpen = ref(false)
const previewHost = ref<HTMLElement | null>(null)
watch([draft, extraction], ([nextDraft, nextExtraction], [previousDraft, previousExtraction]) => {
  if (nextDraft && !previousDraft || nextExtraction && !previousExtraction) previewOpen.value = true
})
watch(() => store.student?.id, () => { profileName.value = store.student?.name ?? ''; renaming.value = false }, { immediate: true })
const profileOptions = computed(() => [{ id: '', name: '-' }, ...store.profiles])
const profileId = computed(() => store.personalMode ? store.student?.id ?? '' : '')
const source = computed(() => draft.value?.plans[0] ?? (store.personalMode ? store.selectedPlan : null))
const attempts = computed(() => draft.value?.attempts ?? (store.personalMode ? store.attempts : []))
const categoryOptions = computed(() => source.value ? assignableCategories(source.value) : [])
const courseStatuses = computed(() => new Map(source.value ? auditCourseRecords(source.value, attempts.value).map(course => [course.id, course.studyStatus]) : []))
const courseStatusLabels = { not_taken: '未修', studying: '在修', failed: '未通过', passed: '已通过' }
const courseNameOrder = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' })
const courseOptions = computed(() => {
  const rank = { not_taken: 0, studying: 0, failed: 1, passed: 2 }
  return (source.value?.courses ?? []).filter(course => !course.importedExtra).map(course => ({ course, status: courseStatuses.value.get(course.id) ?? 'not_taken' }))
    .sort((left, right) => rank[left.status] - rank[right.status] || courseNameOrder.compare(left.course.name, right.course.name))
})
const rows = computed(() => {
  const pending = (row: CourseAttempt) => Number(!row.recognizedCourseId || row.recognitionStatus === 'pending' || row.codeMismatchPending || row.nameMismatchPending || ['outside_plan', 'open_elective', 'review'].includes(row.transcriptMatch ?? ''))
  return groupAttempts(attempts.value, row => row.courseCode)
    .flatMap(group => group.best && (showAll.value || !group.best.recognizedCourseId || group.best.reason !== '课程代码相同') ? [group.best] : [])
    .sort((left, right) => pending(right) - pending(left))
})

function chooseFile(event: Event, type: 'plan' | 'grades') {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0] ?? null
  setFile(file, type)
}

function setFile(file: File | null, type: 'plan' | 'grades') {
  void imports.setFile(file, type).catch(showError)
}

function clearImport() {
  if (parsing.value) return
  previewOpen.value = false
  if (planInput.value) planInput.value.value = ''
  if (gradeInput.value) gradeInput.value.value = ''
  imports.reset()
}

function updateDraftName() {
  if (draft.value) draft.value.student.name = name.value.trim() || inferStudentIdentity(draft.value.attempts).name || '我的学业档案'
}

function clearFile(type: 'plan' | 'grades') {
  const input = type === 'plan' ? planInput.value : gradeInput.value
  if (input) input.value = ''
  setFile(null, type)
}

function cancelRename() {
  profileName.value = store.student?.name ?? ''
  renaming.value = false
}

function showError(error: unknown) {
  ElMessage.error(error instanceof Error ? error.message : '操作没有完成，请重试')
}

function confirmNameMapping(code: string, targetId: string) {
  if (draft.value) {
    confirmCourseNameMatch(draft.value.plans[0]!, draft.value.attempts, code, targetId)
    if (planIndex.value != null) confirmedNames.value.set(planIndex.value, { ...confirmedNames.value.get(planIndex.value), [code]: targetId })
  }
  else store.confirmCourseNameMapping(code, targetId)
}

function saveProfileInfo() {
  try { store.updateImportedProfileInfo(profileName.value); renaming.value = false; ElMessage.success('档案信息已更新') }
  catch (error) { showError(error) }
}

async function preview() {
  if (parsing.value) return
  if (draft.value) { previewOpen.value = true; return }
  const plan = planFile.value
  const grades = gradeFile.value
  if (!grades) return ElMessage.warning('请选择成绩单')
  if (!plan && !store.selectedPlan) return ElMessage.warning('请选择培养方案')
  const selectedPlan = !plan ? cloneData(store.selectedPlan!) : null
  const previousAttempts = !plan ? cloneData(store.attempts) : []
  parsing.value = true
  draft.value = null
  try {
    if (!parsedRecords.value.length) {
      if (!isImportFile(grades)) throw new Error('成绩单尚未解析完成，请重新选择成绩单文件')
      parsedRecords.value = await parseGradeFile(grades)
    }
    if (plan) {
      if (!extraction.value) {
        if (!isImportFile(plan)) throw new Error('培养方案尚未解析完成，请重新选择培养方案文件')
        extraction.value = await parsePlanFile(plan)
        planIndex.value = extraction.value.result.plans.length === 1 ? 0 : null
      }
      buildDraft()
    } else {
      draft.value = createTranscriptState(selectedPlan!, parsedRecords.value, grades.name, name.value, null, previousAttempts)
    }
    showAll.value = false
    previewOpen.value = true
  } catch (error) {
    showError(error)
  } finally {
    parsing.value = false
    imports.persist()
  }
}

function buildDraft() {
  draft.value = null
  const parsed = planIndex.value == null ? null : extraction.value?.result.plans[planIndex.value]
  if (!parsed || !gradeFile.value || !parsedRecords.value.length) return
  const plan = adaptStructuredPlan(cloneData(parsed), planFile.value?.name ?? '-', null)
  plan.ruleSelections = { ...(branchChoices.value.get(planIndex.value!) ?? {}) }
  draft.value = createTranscriptState(plan, cloneData(parsedRecords.value), gradeFile.value.name, name.value, null)
  for (const [code, id] of Object.entries(confirmedNames.value.get(planIndex.value!) ?? {})) if (draft.value.attempts.some(row => row.courseCode === code)) confirmCourseNameMatch(draft.value.plans[0]!, draft.value.attempts, code, id)
}

function selectRule(ruleId: string, index: number | null) {
  if (draft.value) {
    const plan = draft.value.plans[0]!
    plan.ruleSelections ??= {}
    if (index == null) delete plan.ruleSelections[ruleId]
    else plan.ruleSelections[ruleId] = index
    if (planIndex.value != null) branchChoices.value.set(planIndex.value, { ...plan.ruleSelections })
  } else store.updateRuleSelection(ruleId, index)
}

function changeMapping(code: string, target: string, category: string) {
  try {
    if (draft.value) assignCourse(draft.value, code, target, category)
    else store.updateCourseMapping(code, target, category)
  } catch (error) {
    showError(error)
  }
}

function switchProfile(id: string) {
  try {
    store.switchProfile(id || null)
    draft.value = null
    showAll.value = false
  } catch (error) {
    showError(error)
  }
}

function saveDraft() {
  if (!draft.value) return
  try {
    store.saveImportedProfile(draft.value)
    clearImport()
    ElMessage.success('档案已保存并切换')
  } catch (error) {
    showError(error)
  }
}

async function removeProfile() {
  const id = profileId.value
  if (!id) return
  try {
    await ElMessageBox.confirm('将删除此浏览器保存的该档案、成绩和方案。', '删除档案', { type: 'warning' })
  } catch { return }
  try {
    store.removeImportedProfile(id)
  } catch (error) {
    showError(error)
  }
}

function mappedCourse(row: CourseAttempt) {
  return source.value?.courses.find((course) => course.id === row.recognizedCourseId && !course.importedExtra)?.id ?? ''
}
</script>

<template>
  <div class="personal-page">
    <section class="personal-panel profile-panel" aria-labelledby="profile-title">
      <div class="profile-toolbar">
        <div class="panel-title"><span class="panel-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/><path d="M3 11h18"/></svg></span><h2 id="profile-title">当前档案</h2></div>
        <el-select id="active-import-profile" class="profile-select" aria-label="当前档案" :model-value="profileId" :disabled="!store.profiles.length || store.loading || store.auditing || parsing" @change="switchProfile">
          <el-option v-for="profile in profileOptions" :key="profile.id" :label="profile.name" :value="profile.id" />
        </el-select>
        <div v-if="store.personalMode" class="profile-actions">
          <el-button text :disabled="parsing || store.loading || store.auditing" @click="renaming = !renaming">重命名</el-button>
          <el-button text type="danger" :disabled="parsing || store.loading || store.auditing" @click="removeProfile">删除档案</el-button>
        </div>
      </div>
      <form v-if="store.personalMode && renaming" class="profile-rename" @submit.prevent="saveProfileInfo">
        <label for="profile-rename-input">档案名称</label>
        <el-input id="profile-rename-input" v-model="profileName" maxlength="40" aria-label="当前档案名称" :disabled="parsing || store.loading" />
        <el-button native-type="submit" type="primary" :disabled="parsing || store.loading || !profileName.trim()">保存</el-button>
        <el-button :disabled="parsing || store.loading" @click="cancelRename">取消</el-button>
      </form>
    </section>

    <section class="personal-panel import-panel" aria-labelledby="import-title">
      <div class="import-heading"><div class="panel-title"><span class="panel-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 16V3m-4 4 4-4 4 4M4 14v6h16v-6"/></svg></span><h2 id="import-title">导入培养方案和成绩单</h2></div><el-button v-if="planFile || gradeFile || extraction || draft" text :disabled="parsing || store.loading || store.auditing" @click="clearImport">清空本次导入</el-button></div>
      <div class="import-files">
        <div class="import-file" :class="{ 'has-file': planFile, 'is-disabled': parsing || store.loading || store.auditing }">
          <div class="file-heading"><div><h3>培养方案</h3><span class="file-format">Word / PDF</span></div><button v-if="planFile" type="button" class="file-remove" :disabled="parsing || store.loading || store.auditing" aria-label="移除培养方案文件" @click="clearFile('plan')">移除</button><span v-else-if="store.hasImportedData" class="file-current">沿用当前方案</span></div>
          <label class="file-picker">
            <input ref="planInput" type="file" accept=".docx,.pdf" aria-label="选择培养方案文件" :disabled="parsing || store.loading || store.auditing" @change="chooseFile($event, 'plan')" />
            <svg class="file-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 3H5v18h14V8zM14 3v6h5M8 13h8M8 17h5"/></svg>
            <span class="file-name" :title="planFile?.name || store.selectedPlan?.name">{{ planFile?.name || (store.hasImportedData ? store.selectedPlan?.name : '选择培养方案') }}</span>
            <span class="file-action">{{ planFile ? '重新选择' : store.hasImportedData ? '更换文件' : '选择文件' }}</span>
          </label>
        </div>
        <div class="import-file" :class="{ 'has-file': gradeFile, 'is-disabled': parsing || store.loading || store.auditing }">
          <div class="file-heading"><div><h3>教务成绩单</h3><span class="file-format">Excel / DBF / TXT</span></div><button v-if="gradeFile" type="button" class="file-remove" :disabled="parsing || store.loading || store.auditing" aria-label="移除成绩单文件" @click="clearFile('grades')">移除</button></div>
          <label class="file-picker">
            <input ref="gradeInput" type="file" accept=".xlsx,.dbf,.txt" aria-label="选择教务成绩单文件" :disabled="parsing || store.loading || store.auditing" @change="chooseFile($event, 'grades')" />
            <svg class="file-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 3H5v18h14V8zM14 3v6h5M5 12h14M5 16h14M10 12v9"/></svg>
            <span class="file-name" :title="gradeFile?.name">{{ gradeFile?.name || '选择教务成绩单' }}</span>
            <span class="file-action">{{ gradeFile ? '重新选择' : '选择文件' }}</span>
          </label>
        </div>
      </div>
      <div class="import-footer">
        <label class="import-name"><span>档案名称</span><el-input v-model="name" maxlength="40" placeholder="" aria-label="新档案名称" :disabled="parsing || store.loading" @input="updateDraftName" /></label>
        <div class="import-submit"><span v-if="parsing" class="personal-muted" role="status">正在解析…</span><el-button type="primary" :loading="parsing" :disabled="!gradeFile || (!planFile && !store.hasImportedData) || store.loading || store.auditing" @click="preview">解析并预览</el-button></div>
      </div>
    </section>

    <Teleport :to="previewHost || 'body'" :disabled="!previewOpen || !previewHost">
    <section v-if="extraction" class="personal-panel">
      <h2>培养方案解析结果</h2>
      <p>识别到 {{ extraction.result.plans.length }} 套方案。<template v-if="extraction.result.plans.length > 1">请选择与你专业和培养类型对应的方案。</template></p>
      <el-select v-model="planIndex" placeholder="请选择专业与培养类型" aria-label="选择解析的培养方案" :disabled="parsing" @change="buildDraft">
        <el-option v-for="(plan, index) in extraction.result.plans" :key="index" :value="index" :label="plan.name + '（' + plan.trainingType + '，' + plan.courses.length + ' 门课程）'" />
      </el-select>
      <details v-if="extraction.validation.warnings.length || extraction.warnings.length"><summary>解析提示</summary><p v-for="warning in [...extraction.warnings, ...extraction.validation.warnings]" :key="warning" class="personal-muted">{{ warning }}</p></details>
    </section>

    <section v-if="source" class="personal-panel mapping-panel">
      <h2 class="mapping-title">{{ draft ? '导入预览' : '课程对应' }}</h2>
      <el-checkbox v-model="showAll">显示所有有效课程</el-checkbox>
      <table v-if="rows.length" class="mapping-table" aria-label="课程对应">
        <colgroup><col style="width: 12%" /><col style="width: 16%" /><col style="width: 12%" /><col style="width: 13%" /><col style="width: 8%" /><col style="width: 17%" /><col style="width: 22%" /></colgroup>
        <thead><tr><th scope="col">课程代码</th><th scope="col">课程名称</th><th scope="col">状态</th><th scope="col">成绩单原分类</th><th scope="col">最高成绩</th><th scope="col">计入类别</th><th scope="col">对应方案课程</th></tr></thead>
        <tbody><tr v-for="row in rows" :key="row.courseCode">
          <td data-label="课程代码">{{ row.courseCode }}</td>
          <td data-label="课程名称"><span>{{ row.courseName }}<CourseNameNotice :course-code="row.courseCode" :plan="source" :attempts="attempts" :confirm-mapping="confirmNameMapping" /></span></td>
          <td data-label="状态"><el-tag v-if="row.transcriptMatch === 'outside_plan'" type="warning">方案外待认定</el-tag><el-tag v-else-if="row.transcriptMatch === 'open_elective'" type="warning">待归类</el-tag><el-tag v-else-if="row.transcriptMatch === 'review'" type="warning">信息不一致</el-tag><el-tag v-else :type="row.codeMismatchPending || row.nameMismatchPending ? 'warning' : 'success'">{{ row.codeMismatchPending || row.nameMismatchPending ? row.recognizedCourseId ? '待确认' : '待选择' : '已对应' }}</el-tag></td>
          <td data-label="成绩单原分类" :title="[row.sourceCourseCategory, row.sourceCourseGroup].filter(Boolean).join(' / ')"><span>{{ row.sourceCourseCategory || '-' }}<span v-if="row.sourceCourseGroup" class="personal-muted"> / {{ row.sourceCourseGroup }}</span></span></td>
          <td data-label="最高成绩">{{ row.gradeDisplay }}</td>
          <td data-label="计入类别">
            <el-select :model-value="row.categoryId" placeholder="" :aria-label="row.courseName + '计入类别'" @change="(value: string) => changeMapping(row.courseCode, '', value)">
              <el-option label="待核实" value="" />
              <el-option v-for="category in categoryOptions" :key="category.id" :value="category.id" :label="categoryOptionLabel(source, category.id)" />
            </el-select>
          </td>
          <td data-label="对应方案课程">
            <el-select :model-value="mappedCourse(row)" placeholder="" filterable :aria-label="row.courseName + '对应方案课程'" @change="(value: string) => changeMapping(row.courseCode, value, '')">
              <template v-if="mappedCourse(row)" #prefix><span class="course-state-dot" :class="courseStatuses.get(mappedCourse(row)) ?? 'not_taken'" :title="courseStatusLabels[courseStatuses.get(mappedCourse(row)) ?? 'not_taken']" /></template>
              <el-option label="不指定" value="" />
              <el-option v-for="{ course, status } in courseOptions" :key="course.id" :value="course.id" :label="course.code + ' ' + course.name" :aria-label="course.code + ' ' + course.name + '，' + courseStatusLabels[status]">
                <span class="course-option-label"><span class="course-state-dot" :class="status" :title="courseStatusLabels[status]" aria-hidden="true" /><span>{{ course.code }} {{ course.name }}</span></span>
              </el-option>
            </el-select>
          </td>
        </tr></tbody>
      </table>
      <p v-else class="personal-muted">当前没有需要核对的课程。</p>
      <details v-if="source.structured" class="review-details"><summary>查看学分细则规则树</summary><StructuredRules :plan="source" :attempts="attempts" editable @select-rule="selectRule" /></details>
      <details class="review-details"><summary>全部修读记录（{{ attempts.length }} 条）</summary><el-table :data="attempts" row-key="id" max-height="360"><el-table-column prop="courseCode" label="课程代码" width="110" /><el-table-column prop="courseName" label="课程名称" min-width="180" /><el-table-column prop="semester" label="学期" min-width="170" /><el-table-column prop="gradeDisplay" label="本次成绩" width="90" /><el-table-column prop="gradePoint" label="绩点" width="75" /><el-table-column prop="originalCredits" label="学分" width="75" /><el-table-column prop="studyStatusSource" label="考试性质" width="110" /></el-table></details>
      <div v-if="draft"><el-button type="primary" :disabled="store.loading || store.auditing" @click="saveDraft">确认并保存档案</el-button></div>
    </section>
    </Teleport>
    <el-dialog v-model="previewOpen" title="导入预览" width="min(1320px, 96vw)" top="5vh" append-to="#academic-clarity">
      <div ref="previewHost" class="import-preview-body" />
    </el-dialog>
  </div>
</template>

<style scoped>
.personal-page { display: grid; gap: 16px; }
.import-preview-body { display: grid; gap: 16px; max-height: 76vh; overflow: auto; }
.review-details > summary { cursor: pointer; }
.personal-panel { min-width: 0; display: grid; gap: 12px; padding: 20px; border: 1px solid var(--aq-border); border-radius: 8px; background: var(--aq-surface); }
.personal-panel h2 { font-size: 16px; font-weight: 500; }
.mapping-panel { container-type: inline-size; }
.personal-panel .mapping-title { font-size: 20px; font-weight: 600; }
.mapping-table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13px; line-height: 1.6; }
.mapping-table th, .mapping-table td { padding: 12px 6px; border-bottom: 1px solid var(--aq-border); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mapping-table th { color: var(--aq-subtle); font-weight: 500; }
.mapping-table tbody tr:hover { background: var(--aq-softblue); }
.mapping-table :deep(.el-tag) { max-width: 100%; }
.mapping-table :deep(.el-select) { width: 100%; min-width: 0; }
.mapping-table :deep(.el-select__wrapper) { min-width: 0; }
@container (max-width: 720px) {
  .mapping-table, .mapping-table tbody { display: block; }
  .mapping-table colgroup { display: none; }
  .mapping-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .mapping-table tr { display: grid; gap: 10px; padding: 16px 0; border-bottom: 1px solid var(--aq-border); }
  .mapping-table td { display: grid; grid-template-columns: 7em minmax(0, 1fr); gap: 12px; align-items: center; padding: 0; border: 0; }
  .mapping-table td::before { content: attr(data-label); color: var(--aq-subtle); }
  .mapping-table td > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .mapping-table td > :deep(.el-tag) { justify-self: start; }
}
.panel-title { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.import-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.panel-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; color: var(--aq-blue); background: var(--aq-softblue); border-radius: 8px; }
.panel-icon svg { width: 19px; height: 19px; }
.profile-panel { gap: 0; }
.profile-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.profile-select { flex: 1; min-width: 160px; max-width: 320px; }
.profile-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.profile-actions :deep(.el-button) { margin-left: 0; padding-inline: 7px; }
.profile-rename { display: flex; align-items: center; gap: 10px; padding-top: 16px; margin-top: 16px; border-top: 1px solid var(--aq-border); }
.profile-rename label { flex-shrink: 0; font-size: 13px; color: var(--aq-subtle); }
.profile-rename :deep(.el-input) { max-width: 320px; }
.profile-rename :deep(.el-button + .el-button) { margin-left: 0; }
.import-panel { gap: 20px; padding-bottom: 0; }
.import-files { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.import-file { min-width: 0; border: 1px solid var(--aq-border); border-radius: 8px; overflow: hidden; background: var(--aq-surface); transition: border-color .15s; }
.import-file:focus-within, .import-file:not(.is-disabled):hover { border-color: var(--aq-blue); }
.import-file.has-file { border-color: color-mix(in srgb, var(--aq-blue) 35%, var(--aq-border)); }
.file-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px 0; }
.file-heading h3 { font-size: 14px; font-weight: 500; }
.file-format { display: block; margin-top: 3px; color: var(--aq-subtle); font-size: 11px; }
.file-current { color: var(--aq-blue); background: var(--aq-softblue); font-size: 11px; padding: 3px 7px; border-radius: 4px; white-space: nowrap; }
.file-remove { background: none; border: 0; color: var(--aq-subtle); font: inherit; font-size: 12px; padding: 3px 0; cursor: pointer; }
.file-remove:hover { color: var(--aq-blue); }
.file-picker { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 9px; padding: 14px 20px 20px; cursor: pointer; }
.file-picker input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.file-picker input:disabled { cursor: default; }
.file-symbol { width: 28px; height: 28px; color: var(--aq-subtle); }
.has-file .file-symbol { color: var(--aq-blue); }
.file-name { display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; font-size: 13px; color: var(--aq-text); }
.file-action { color: var(--aq-blue); font-size: 12px; }
.is-disabled { opacity: .65; }
.import-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; padding: 16px 0; border-top: 1px solid var(--aq-border); }
.import-name { display: flex; align-items: center; gap: 12px; flex: 1; max-width: 370px; min-width: 220px; font-size: 13px; }
.import-name > span { flex-shrink: 0; color: var(--aq-subtle); }
.import-submit { display: flex; align-items: center; gap: 14px; margin-left: auto; }
@media (max-width: 640px) {
  .personal-panel { padding: 16px; }
  .profile-toolbar { gap: 12px; }
  .profile-toolbar > .panel-title { width: 100%; }
  .profile-select { max-width: none; }
  .profile-actions { width: 100%; justify-content: flex-end; gap: 4px; }
  .profile-rename { flex-wrap: wrap; }
  .profile-rename :deep(.el-input) { flex: 1; min-width: 140px; max-width: none; }
  .import-panel { padding-bottom: 0; }
  .import-files { grid-template-columns: 1fr; gap: 12px; }
  .file-picker { padding-block: 12px 16px; }
  .import-name { min-width: 0; width: 100%; max-width: none; flex-basis: 100%; }
}
.personal-muted { color: var(--aq-subtle); font-size: 13px; }
.course-option-label { display: inline-flex; align-items: center; gap: 8px; }
.course-state-dot { display: inline-block; flex: 0 0 8px; width: 8px; height: 8px; border-radius: 50%; background: #a7afb9; }
.course-state-dot.failed { background: #d56868; }
.course-state-dot.passed { background: #48a185; }
</style>
