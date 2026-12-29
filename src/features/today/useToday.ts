// Inicio (6), read from the local database (see useInstitutionData).
import { useCallback } from 'react';
import type { SyncDatabase } from '../../services/sync/database';
import { readOffer } from '../challenge/challenge';
import { readTimeScale } from '../challenge/useChallenge';
import { NOTHING_PENDING, readPending, useReadOnChange } from '../assessments/pendingWork';
import { useInstitutionData } from '../shell/useInstitutionData';
import { loadToday } from './todayData';

/** `institutionIds`: the ones where the person is a student; without any, only what is theirs. */
export function useToday(userId: number, institutionIds: number[], activeInstitutionId: number | null) {
  const ids = institutionIds.join(',');
  const read = useCallback(
    async (db: SyncDatabase, now: Date) => {
      const today = await loadToday(db, { userId, institutionIds: ids ? ids.split(',').map(Number) : [], activeInstitutionId, now });
      // Without it, Hoy still works.
      const challenge = await readOffer(db, { studentId: userId, now, timeScale: await readTimeScale() }).catch(() => null);
      return { ...today, challenge, ...(activeInstitutionId === null ? NOTHING_PENDING : await readPending(db, { userId, institutionId: activeInstitutionId, now })) };
    },
    [userId, ids, activeInstitutionId],
  );
  const data = useInstitutionData({ userId, institutionId: activeInstitutionId, read, notRead: 'No pudimos leer tu repaso de hoy. Intenta de nuevo.' });
  useReadOnChange(data.state, data.reload);
  return data;
}
