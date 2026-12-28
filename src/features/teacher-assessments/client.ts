// The assessments API bound to one institution and to the session, for screens 30 and 31.
import { ApiError } from '../../services/api/client';
import { withDeadline } from '../../services/api/decks';
import { type AssessmentSettings, type NewAssessment, teacherAssessmentsApi as api } from '../../services/api/teacherAssessments';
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
    detail: async (id: number) => (await run((t) => api.detail(t, i, id))).assessment,
    create: async (input: NewAssessment) => (await run((t) => api.create(t, i, input))).assessment,
    update: async (id: number, patch: Partial<AssessmentSettings>) => (await run((t) => api.update(t, i, id, patch))).assessment,
    remove: (id: number) => run((t) => api.remove(t, i, id)),
  };
}
export type AssessmentsClient = ReturnType<typeof bindAssessments>;

/** The answer was lost: the server may have done it. */
export const isUncertain = (err: unknown) => !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
