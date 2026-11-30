<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useAcademicStore } from '@/stores/academic'
import { parseGradeFile } from '@/services/imports/parseFiles'
import { createTranscriptState } from '@/services/imports/personalState'
import { summarizeTranscript } from '@/services/transcript'
import type { AppState } from '@/types'
import CourseNameNotice from '@/components/CourseNameNotice.vue'
import { cloneData } from '@/utils/clone'
import { confirmCourseNameMatch } from '@/services/imports/classification'

const store = useAcademicStore()
const visible = computed({ get: () => store.importDialogOpen, set: value => { store.importDialogOpen = value } })
const parsing = ref(false), fileName = ref(''), draft = ref<AppState | null>(null)
const onlyOutside = ref(false)
const previewPlan = computed(() => draft.value?.plans[0] ?? null)
const rows = computed(() => draft.value?.attempts ?? [])
function confirmNameMapping(code: string, targetId: string) {
  if (previewPlan.value) confirmCourseNameMatch(previewPlan.value, rows.value, code, targetId)
}
const summary = computed(() => summarizeTranscript(rows.value, previewPlan.value ?? undefined))
const shownRows = computed(() => onlyOutside.value ? rows.value.filter(row => !row.recognizedCourseId || row.recognitionStatus === 'pending' || row.codeMismatchPending || row.transcriptMatch === 'review') : rows.value)
watch(visible, open => { if (open) { draft.value = null; fileName.value = ''; onlyOutside.value = false } })

async function choose(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  if (!file || !store.selectedPlan || parsing.value || store.loading || store.auditing) return
  const plan = cloneData(store.selectedPlan), previousAttempts = cloneData(store.attempts)
  parsing.value = true; draft.value = null; fileName.value = ''
  try {
    const parsed = await parseGradeFile(file)
    draft.value = createTranscriptState(plan, parsed, file.name, '', null, previousAttempts)
    fileName.value = file.name
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '成绩单读取失败'); input.value = '' }
  finally { parsing.value = false }
}
function save() {
  if (!draft.value || !rows.value.length || parsing.value || store.loading || store.auditing) return
  try {
    store.saveImportedProfile(draft.value)
    draft.value = null
    visible.value = false; ElMessage.success('档案已保存并切换')
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '保存失败') }
}
</script>

<template>
  <el-dialog v-model="visible" title="导入成绩单" width="min(1100px, 96vw)" append-to-body destroy-on-close :close-on-click-modal="!parsing" :close-on-press-escape="!parsing" :show-close="!parsing">
    <div class="grade-import">
      <p>Excel / DBF / TXT</p>
      <p v-if="!store.selectedPlan">请先到<router-link to="/personal" @click="visible = false">档案导入</router-link>上传培养方案和成绩单。</p>
      <input type="file" accept=".xlsx,.dbf,.txt" aria-label="选择教务成绩单" :disabled="parsing || store.loading || store.auditing || !store.selectedPlan" @change="choose">
      <p v-if="parsing">正在读取成绩单…</p>
      <template v-if="rows.length">
        <p>{{ fileName }} · {{ summary.recordCount }} 条记录 · {{ summary.courseCount }} 门课程 · {{ summary.repeatCourseCount }} 门有多次成绩</p>
        <p>成绩单已获 {{ summary.earnedCredits }} 学分 · 最高成绩加权绩点 {{ summary.gpa ?? '—' }}（含未通过课程） · 已通过数值成绩均分 {{ summary.passedAverage ?? '—' }}</p>
        <el-checkbox v-model="onlyOutside">只看方案外或待核对课程</el-checkbox>
        <el-table :data="shownRows" row-key="id" max-height="380">
          <el-table-column prop="courseCode" label="课程代码" width="110" />
          <el-table-column label="课程名称" min-width="180"><template #default="{ row }">{{ row.courseName }}<CourseNameNotice v-if="previewPlan" :course-code="row.courseCode" :plan="previewPlan" :attempts="rows" :confirm-mapping="confirmNameMapping" /></template></el-table-column>
          <el-table-column prop="semester" label="学期" min-width="170" />
          <el-table-column prop="gradeDisplay" label="本次成绩" width="90" />
          <el-table-column prop="gradePoint" label="绩点" width="75" />
          <el-table-column prop="originalCredits" label="学分" width="75" />
          <el-table-column prop="studyStatusSource" label="考试性质" width="105" />
          <el-table-column label="课程对应" min-width="130"><template #default="{ row }"><el-tag :type="!row.nameMismatchPending && ['matched', 'physical_education', 'component', 'category', 'manual'].includes(row.transcriptMatch) ? 'success' : 'warning'">{{ row.transcriptMatch === 'name_match' || row.nameMismatchPending ? row.recognizedCourseId ? '待确认' : '待选择' : ['matched', 'physical_education', 'component', 'category', 'manual'].includes(row.transcriptMatch) ? '已对应' : row.transcriptMatch === 'outside_plan' ? '方案外待认定' : row.transcriptMatch === 'open_elective' ? '待归类' : '信息不一致' }}</el-tag></template></el-table-column>
        </el-table>
      </template>
    </div>
    <template #footer><el-button :disabled="parsing" @click="visible = false">取消</el-button><el-button type="primary" :loading="store.loading" :disabled="!rows.length || parsing || store.auditing" @click="save">确认导入</el-button></template>
  </el-dialog>
</template>

<style scoped>
.grade-import { display: grid; gap: 12px; }
.grade-import p { margin: 0; }
.muted { font-size: 12px; color: var(--aq-subtle); }
</style>
