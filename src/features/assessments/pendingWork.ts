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
import { onScreenChange } from './onScreen';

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

/** It is only shown: nothing can be done in it. */
export const isSuspendedInstitution = async (db: SyncDatabase, institutionId: number) =>
  (await db.getFirstAsync("SELECT 1 FROM institution WHERE institution_id = ? AND status = 'suspended'", [institutionId])) !== null;

/** Nothing of a suspended institution. */
export async function readPending(db: SyncDatabase, input: Input): Promise<{ assessments: AssessmentSummary[]; pending: Pending }> {
  const { assessments, results } = await readAssessData(db, input);
  const suspended = await isSuspendedInstitution(db, input.institutionId);
  const isPending = ({ phase }: AssessmentSummary) => phase === 'open' || phase === 'in_progress';
  return { assessments, pending: suspended ? { assessments: [], results: [] } : { assessments: assessments.filter(isPending), results: results.filter((r) => r.plan?.pending.length) } };
}

export const isPlanForToday = ({ plan }: AttemptResult) => plan !== null && plan.pending.length > 0 && sessionDay(plan) === plan.day;

/** What can be done today on this phone: Evaluar shows the same ones under "Para hacer hoy". */
export const forToday = ({ assessments, results }: Pending): Pending => ({
  assessments: assessments.filter((a) => (a.phase === 'open' || a.phase === 'in_progress') && !a.isElsewhere),
  results: results.filter(isPlanForToday),
});
export const countToday = (pending: Pending) => {
  const { assessments, results } = forToday(pending);
  return assessments.length + results.length;
};

/** What is left in another institution of the person, which Evaluar only shows once it is the active one. */
export type PendingElsewhere = { institutionId: number; assessments: number; plans: number };

/** The institutions with something left, and every assessment read, to know when to read again. */
export async function readPendingElsewhere(db: SyncDatabase, { userId, institutionIds, now }: { userId: number; institutionIds: number[]; now: Date }) {
  const elsewhere: PendingElsewhere[] = [];
  const all: AssessmentSummary[] = [];
  for (const institutionId of institutionIds) {
    const { assessments, pending } = await readPending(db, { userId, institutionId, now });
    all.push(...assessments);
    const counts = { assessments: pending.assessments.length, plans: pending.results.length };
    if (counts.assessments + counts.plans) elsewhere.push({ institutionId, ...counts });
  }
  return { elsewhere, assessments: all };
}

/** The number next to Evaluar in the tab bar; 0 while it is not known. */
export function usePendingCount(userId: number, institutionId: number): number {
  const read = useCallback((db: SyncDatabase, now: Date) => readPending(db, { userId, institutionId, now }), [userId, institutionId]);
  const { state, reload } = useInstitutionData({ userId, institutionId, read, notRead: '' });
  useReadOnChange(state, reload);
  return state.status === 'ready' ? countToday(state.data.pending) : 0;
}

/** Reads again when an assessment opens or closes, on the next day, or when the attempt on screen is another one. */
export function useReadOnChange(state: Loaded<{ assessments: AssessmentSummary[]; at: Date }>, reload: () => Promise<void>) {
  useEffect(() => onScreenChange(() => void reload()), [reload]);
  useEffect(() => {
    if (state.status !== 'ready') return;
    const { assessments, at } = state.data;
    const timer = setTimeout(() => void reload(), Math.max(0, nextChange(assessments, at).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [state, reload]);
}
