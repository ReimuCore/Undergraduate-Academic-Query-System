import { SCHEMA_VERSION } from '@/types'
import type { AppState } from '@/types'

export function createEmptyState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    student: { id: 'empty-profile', name: '-', studentNumber: '-', institution: '-', major: null, enrollmentYear: null, selectedPlanId: '', gpa: null },
    plans: [], attempts: [], recordsUpdatedAt: '', recordsVersion: 0, report: null,
  }
}

export function hasImportedFiles(state: AppState) {
  const plan = state.plans.find(plan => plan.id === state.student.selectedPlanId)
  return Boolean(plan?.courses.length && state.attempts.length && plan.sources.some(source => !source.isDemo))
}
