// The assessments API bound to one institution and to the session, for screens 30, 31 and 32.
import { ApiError } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import { type AssessmentSettings, type ExceptionInput, type NewAssessment, teacherAssessmentsApi as api } from '../../services/api/teacherAssessments';
import type { AccessRunner } from '../teacher/teacherClient';

export const OFFLINE =
  'Las evaluaciones se guardan en el servidor, así que necesitas conexión a internet. Revísala e intenta de nuevo.';

export function bindAssessments(withAccess: AccessRunner, institutionId: number) {
  const run: AccessRunner = async (call) => {
    try {
      return await withDeadline(withAccess(call));
    } catch (err) {
      throw err instanceof ApiError && err.code === 'NETWORK' ? new ApiError(0, 'NETWORK', OFFLINE) : err;
    }
  };
  const i = institutionId;
  return {
    list: async () => (await run((t) => api.list(t, i))).assessments,
    /** Those with grades to read: a draft of an archived section has none and can no longer be published. */
    listArchived: async () => (await run((t) => api.list(t, i, true))).assessments.filter((a) => a.phase !== 'draft'),
    detail: async (id: number) => (await run((t) => api.detail(t, i, id))).assessment,
    create: async (input: NewAssessment) => (await run((t) => api.create(t, i, input))).assessment,
    update: async (id: number, patch: Partial<AssessmentSettings>) => (await run((t) => api.update(t, i, id, patch))).assessment,
    remove: (id: number) => run((t) => api.remove(t, i, id)),
    availableCards: async (id: number) => (await run((t) => api.availableCards(t, i, id))).cards,
    addQuestions: async (id: number, cardIds: number[]) => (await run((t) => api.addQuestions(t, i, id, cardIds))).assessment,
    reorder: async (id: number, questionIds: number[]) => (await run((t) => api.reorder(t, i, id, questionIds))).assessment,
    rewrite: async (id: number, questionId: number, prompt: string) => (await run((t) => api.rewrite(t, i, id, questionId, prompt))).assessment,
    removeQuestion: async (id: number, questionId: number) => (await run((t) => api.removeQuestion(t, i, id, questionId))).assessment,
    publish: async (id: number) => (await run((t) => api.publish(t, i, id))).assessment,
    close: async (id: number) => (await run((t) => api.close(t, i, id))).assessment,
    reopen: async (id: number, closesAt: string) => (await run((t) => api.reopen(t, i, id, closesAt))).assessment,
    grades: (id: number) => run((t) => api.grades(t, i, id)),
    gradesCsv: (id: number) => run((t) => api.gradesCsv(t, i, id)),
    grant: async (id: number, studentId: number, input: ExceptionInput) => (await run((t) => api.grant(t, i, id, studentId, input))).exception,
    voidAttempt: (id: number, attemptId: string) => run((t) => api.voidAttempt(t, i, id, attemptId)),
  };
}
export type AssessmentsClient = ReturnType<typeof bindAssessments>;

/** The answer was lost: the server may have done it. */
export const isUncertain = (err: unknown) => !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
