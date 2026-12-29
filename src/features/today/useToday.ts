// Inicio (6), read from the local database (see useInstitutionData).
import { useCallback } from 'react';
import type { SyncDatabase } from '../../services/sync/database';
import { readOffer } from '../challenge/challenge';
import { readTimeScale } from '../challenge/useChallenge';
import { readPending, readPendingElsewhere, useReadOnChange } from '../assessments/pendingWork';
import { useInstitutionData } from '../shell/useInstitutionData';
import { loadToday } from './todayData';

/** `institutionIds`: the ones where the person is a student. */
export function useToday(userId: number, institutionIds: number[], activeInstitutionId: number) {
  const ids = institutionIds.join(',');
  const read = useCallback(
    async (db: SyncDatabase, now: Date) => {
      const institutionIds = ids.split(',').map(Number);
      const today = await loadToday(db, { userId, institutionIds, activeInstitutionId, now });
      // Without it, Hoy still works.
      const challenge = await readOffer(db, { studentId: userId, now, timeScale: await readTimeScale() }).catch(() => null);
      const { assessments, pending } = await readPending(db, { userId, institutionId: activeInstitutionId, now });
      const others = await readPendingElsewhere(db, { userId, institutionIds: institutionIds.filter((id) => id !== activeInstitutionId), now });
      return { ...today, challenge, pending, elsewhere: others.elsewhere, assessments: [...assessments, ...others.assessments] };
    },
    [userId, ids, activeInstitutionId],
  );
  const data = useInstitutionData({ userId, institutionId: activeInstitutionId, read, notRead: 'No pudimos leer tu repaso de hoy. Intenta de nuevo.' });
  useReadOnChange(data.state, data.reload);
  return data;
}
