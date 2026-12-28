// Inicio (6), read from the local database (see useInstitutionData).
import { useCallback } from 'react';
import type { SyncDatabase } from '../../services/sync/database';
import { useInstitutionData } from '../shell/useInstitutionData';
import { loadToday } from './todayData';

/** `institutionIds`: the ones where the person is a student. */
export function useToday(userId: number, institutionIds: number[], activeInstitutionId: number) {
  const ids = institutionIds.join(',');
  const read = useCallback(
    (db: SyncDatabase, now: Date) => loadToday(db, { userId, institutionIds: ids.split(',').map(Number), activeInstitutionId, now }),
    [userId, ids, activeInstitutionId],
  );
  return useInstitutionData({ userId, institutionId: activeInstitutionId, read, notRead: 'No pudimos leer tu repaso de hoy. Intenta de nuevo.' });
}
