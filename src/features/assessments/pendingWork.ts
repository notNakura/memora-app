// What is left to do in Evaluar (12): it is also told in Hoy (6) and in the tab bar.
import { useCallback, useEffect } from 'react';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useInstitutionData } from '../shell/useInstitutionData';
import type { Loaded } from '../teacher/parts';
import { type AssessmentSummary, nextChange, readAssessments, withRetakes } from './assessmentList';
import { type AttemptResult, readResults } from './attemptResults';
import { settleAttempts } from './attempts';
import { sessionDay } from './assessmentTexts';

type Input = { userId: number; institutionId: number; now: Date };
export type AssessData = { assessments: AssessmentSummary[]; results: AttemptResult[] };

/** The assessments as they are now, after ending the ones whose time ran out with the application closed. */
export async function readAssessData(db: SyncDatabase, { userId, institutionId, now }: Input): Promise<AssessData> {
  if (await settleAttempts(db, userId, now)) void requestSync();
  const assessments = await readAssessments(db, { userId, institutionId, now });
  const results = await readResults(db, { userId, institutionId, now });
  return { assessments: withRetakes(assessments, results), results };
}

/** The assessments that can be presented now, or are halfway, and the plans with cards left. */
export type Pending = AssessData;

/** Without an institution there are no assessments. */
export const NOTHING_PENDING: { assessments: AssessmentSummary[]; pending: Pending } = { assessments: [], pending: { assessments: [], results: [] } };

/** Nothing of a suspended institution: it is only shown. */
export async function readPending(db: SyncDatabase, input: Input): Promise<{ assessments: AssessmentSummary[]; pending: Pending }> {
  const { assessments, results } = await readAssessData(db, input);
  const suspended = await db.getFirstAsync("SELECT 1 FROM institution WHERE institution_id = ? AND status = 'suspended'", [input.institutionId]);
  const isPending = ({ phase }: AssessmentSummary) => phase === 'open' || phase === 'in_progress';
  return { assessments, pending: suspended ? { assessments: [], results: [] } : { assessments: assessments.filter(isPending), results: results.filter((r) => r.plan?.pending.length) } };
}

/** What can be done today on this phone. */
export const countToday = ({ assessments, results }: Pending) =>
  assessments.filter((a) => !a.isElsewhere).length + results.filter(({ plan }) => plan && sessionDay(plan) === plan.day).length;

/** The number next to Evaluar in the tab bar; 0 while it is not known. */
export function usePendingCount(userId: number, institutionId: number): number {
  const read = useCallback((db: SyncDatabase, now: Date) => readPending(db, { userId, institutionId, now }), [userId, institutionId]);
  const { state, reload } = useInstitutionData({ userId, institutionId, read, notRead: '' });
  useReadOnChange(state, reload);
  return state.status === 'ready' ? countToday(state.data.pending) : 0;
}

/** Reads again when an assessment opens or closes, or on the next day. */
export function useReadOnChange(state: Loaded<{ assessments: AssessmentSummary[]; at: Date }>, reload: () => Promise<void>) {
  useEffect(() => {
    if (state.status !== 'ready') return;
    const { assessments, at } = state.data;
    const timer = setTimeout(() => void reload(), Math.max(0, nextChange(assessments, at).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [state, reload]);
}
