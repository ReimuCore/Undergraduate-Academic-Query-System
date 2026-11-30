import { ElMessage } from 'element-plus'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import * as auditService from '@/services/auditService'
import * as curriculumService from '@/services/curriculumService'
import * as recordService from '@/services/recordService'
import * as studentService from '@/services/studentService'
import type { AppState, AttemptInput, CourseAttempt, CurriculumPlan } from '@/types'
import { downloadText } from '@/utils/download'
import { cloneData } from '@/utils/clone'

export const useAcademicStore = defineStore('academic', () => {
  const ready = ref(false)
  const loading = ref(false)
  const auditing = ref(false)
  const student = ref<AppState['student'] | null>(null)
  const attempts = ref<CourseAttempt[]>([])
  const plans = ref<CurriculumPlan[]>([])
  const recordsUpdatedAt = ref('')
  const recordsVersion = ref(0)
  const report = ref<AppState['report']>(null)
  const importDialogOpen = ref(false)
  const profiles = ref<ReturnType<typeof studentService.listProfiles>>([])
  const personalMode = computed(() => profiles.value.some((profile) => profile.id === student.value?.id))

  const selectedPlan = computed(() => plans.value.find((plan) => plan.id === student.value?.selectedPlanId) ?? null)
  const hasImportedData = computed(() => Boolean(selectedPlan.value?.courses.length && attempts.value.length && selectedPlan.value.sources.some(source => !source.isDemo)))
  const confirmedPlans = computed(() => plans.value.filter((plan) => plan.status === 'confirmed'))

  const reportStale = computed(() => {
    if (!report.value) return false
    if (report.value.stale) return true
    if (report.value.recordsVersion !== recordsVersion.value) return true
    if (student.value && report.value.planId !== student.value.selectedPlanId) return true
    if (selectedPlan.value && report.value.planVersion !== selectedPlan.value.version) return true
    return false
  })

  function apply(state: AppState) {
    profiles.value = studentService.listProfiles()
    student.value = state.student
    attempts.value = state.attempts
    plans.value = state.plans
    recordsUpdatedAt.value = state.recordsUpdatedAt
    recordsVersion.value = state.recordsVersion
    report.value = state.report
  }

  function switchProfile(id: string | null) {
    if (loading.value || auditing.value) return
    apply(studentService.switchProfile(id))
    importDialogOpen.value = false
  }

  function saveImportedProfile(state: AppState) {
    if (loading.value || auditing.value) throw new Error('请等待当前操作完成')
    apply(studentService.saveImportedProfile(cloneData(state)))
  }

  function removeImportedProfile(id: string) {
    if (loading.value || auditing.value) throw new Error('请等待当前操作完成')
    apply(studentService.removeImportedProfile(id))
  }

  function updateCourseMapping(code: string, courseId: string, categoryId: string) {
    if (!personalMode.value || loading.value || auditing.value) throw new Error('请先切换到个人档案并等待当前操作完成')
    apply(studentService.updateCourseMapping(code, courseId, categoryId))
  }

  async function init() {
    loading.value = true
    try {
      apply(await studentService.loadState())
      ready.value = true
    } catch (error) {
      ElMessage.error(errorText(error))
    } finally {
      loading.value = false
    }
  }

  function updateRuleSelection(ruleId: string, index: number | null) {
    if (loading.value || auditing.value) return
    apply(studentService.updateRuleSelection(ruleId, index))
  }

  function updateImportedProfileInfo(name: string, institution?: string) {
    if (!personalMode.value || loading.value || auditing.value) return
    apply(studentService.updateImportedProfileInfo(name, institution))
  }

  function confirmCourseNameMapping(code: string, targetId: string) {
    if (!personalMode.value || loading.value || auditing.value) throw new Error('请等待当前操作完成后确认')
    apply(studentService.confirmCourseNameMapping(code, targetId))
  }

  async function runMutation(task: () => Promise<AppState>, success?: string) {
    loading.value = true
    try {
      apply(await task())
      if (success) ElMessage.success(success)
    } catch (error) {
      ElMessage.error(errorText(error))
      throw error
    } finally {
      loading.value = false
    }
  }

  async function selectPlan(planId: string) {
    await runMutation(() => studentService.selectPlan(planId), '已切换当前审核方案，请重新执行审核')
  }

  async function saveAttempt(input: AttemptInput, id?: string) {
    await runMutation(
      () => (id ? recordService.updateAttempt(id, input) : recordService.createAttempt(input)),
      id ? '记录已更新，原审核结果已过期' : '记录已新增，原审核结果已过期',
    )
  }

  async function removeAttempt(id: string) {
    await runMutation(() => recordService.deleteAttempt(id), '记录已删除，原审核结果已过期')
  }

  async function markCourseNotTaken(courseCode: string) {
    await runMutation(() => recordService.markCourseNotTaken(courseCode), '已改为未修，进度已重新计算')
  }

  async function importAttempts(rows: CourseAttempt[]) {
    loading.value = true
    try {
      const result = await recordService.importAttempts(rows)
      apply(result.state)
      ElMessage.success(`导入完成：新增 ${result.imported} 条，替换 ${result.replaced} 条。原审核结果已过期。`)
      importDialogOpen.value = false
    } catch (error) {
      ElMessage.error(errorText(error))
      throw error
    } finally {
      loading.value = false
    }
  }

  async function createDraft(planId: string) {
    loading.value = true
    try {
      const result = await curriculumService.createDraftFrom(planId)
      apply(result.state)
      ElMessage.success('已生成草稿，原确认版本保持不变')
      return result.createdId
    } catch (error) {
      ElMessage.error(errorText(error))
      throw error
    } finally {
      loading.value = false
    }
  }

  async function removeDraft(planId: string) {
    await runMutation(() => curriculumService.deleteDraft(planId), '草稿已删除')
  }

  async function commitPlan(plan: CurriculumPlan, options: { confirm: boolean; makeCurrent: boolean }) {
    const success = options.confirm ? '方案已确认' : '草稿已保存'
    await runMutation(() => curriculumService.commitPlan(plan, options), success)
  }

  async function executeAudit() {
    if (auditing.value) return
    auditing.value = true
    try {
      apply(await auditService.runAudit())
      ElMessage.success('审核已完成')
    } catch (error) {
      ElMessage.error(errorText(error))
    } finally {
      auditing.value = false
    }
  }

  function exportReport() {
    if (!report.value || !student.value) {
      ElMessage.warning('尚无审核结果，请先执行审核')
      return
    }
    const state: AppState = {
      schemaVersion: 1,
      student: student.value,
      attempts: attempts.value,
      plans: plans.value,
      recordsUpdatedAt: recordsUpdatedAt.value,
      recordsVersion: recordsVersion.value,
      report: report.value,
    }
    const content = auditService.buildExportText(state)
    const stamp = report.value.generatedAt.replace(/[-: ]/g, '')
    downloadText(`模拟审核报告-${student.value.name}-${stamp}.txt`, content)
  }

  function openImport() {
    importDialogOpen.value = true
  }

  return {
    ready,
    loading,
    auditing,
    student,
    attempts,
    plans,
    recordsUpdatedAt,
    recordsVersion,
    report,
    importDialogOpen,
    profiles,
    personalMode,
    hasImportedData,
    selectedPlan,
    confirmedPlans,
    reportStale,
    init,
    switchProfile,
    saveImportedProfile,
    removeImportedProfile,
    updateCourseMapping,
    confirmCourseNameMapping,
    updateRuleSelection,
    updateImportedProfileInfo,
    selectPlan,
    saveAttempt,
    removeAttempt,
    markCourseNotTaken,
    importAttempts,
    createDraft,
    removeDraft,
    commitPlan,
    executeAudit,
    exportReport,
    openImport,
  }
})

function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作没有完成，请稍后重试'
}
