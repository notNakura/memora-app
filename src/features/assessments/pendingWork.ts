// What is left to do in Evaluar (12): it is also told in Hoy (6) and in the tab bar.
import { useEffect } from 'react';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import type { Loaded } from '../teacher/parts';
import { type AssessmentSummary, nextChange, readAssessments, withRetakes } from './assessmentList';
import { type AttemptResult, readResults } from './attemptResults';
import { settleAttempts } from './attempts';

type Input = { userId: number; institutionId: number; now: Date };
export type AssessData = { assessments: AssessmentSummary[]; results: AttemptResult[] };

/** The assessments as they are now, after ending the ones whose time ran out with the application closed. */
export async function readAssessData(db: SyncDatabase, { userId, institutionId, now }: Input): Promise<AssessData> {
  if (await settleAttempts(db, userId, now)) void requestSync();
  const assessments = await readAssessments(db, { userId, institutionId, now });
  const results = await readResults(db, { userId, institutionId, now });
  return { assessments: withRetakes(assessments, results), results };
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
