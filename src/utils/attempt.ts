import type { CourseAttempt } from '@/types'

export function attemptFieldsOf(attempt: CourseAttempt | null | undefined) {
  return {
    maximumGrade: attempt?.maximumGrade ?? null, grade: attempt?.grade ?? null,
    makeupGrade: attempt?.makeupGrade ?? null, retakeGrade: attempt?.retakeGrade ?? null,
    gradePoint: attempt?.gradePoint ?? null, gradeAcademicYear: attempt?.gradeAcademicYear ?? null,
    gradeSemester: attempt?.gradeSemester ?? null, suggestedAcademicYear: attempt?.suggestedAcademicYear ?? null,
    suggestedSemester: attempt?.suggestedSemester ?? null, sourceCourseCategory: attempt?.sourceCourseCategory ?? null,
    courseNature: attempt?.courseNature ?? null, studyStatusSource: attempt?.studyStatusSource ?? null,
    requirementGroupPath: [...(attempt?.requirementGroupPath ?? [])],
    sourceRecordId: attempt?.sourceRecordId, transcriptMatch: attempt?.transcriptMatch, transcriptNotes: attempt?.transcriptNotes,
    codeMismatchPending: attempt?.codeMismatchPending ?? false,
    nameMismatchPending: attempt?.nameMismatchPending ?? false,
    transcriptFields: attempt?.transcriptFields, sourceCourseGroup: attempt?.sourceCourseGroup ?? null, examType: attempt?.examType ?? null,
    weightedGradePoint: attempt?.weightedGradePoint ?? null, gradeNote: attempt?.gradeNote ?? null, teachingClass: attempt?.teachingClass ?? null,
    candidateCourseIds: attempt?.candidateCourseIds, classificationReview: attempt?.classificationReview ?? null,
  }
}
