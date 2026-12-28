// Evaluar (12) connected to the session and the local database.
import { useCallback } from 'react';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useInstitutionData } from '../shell/useInstitutionData';
import { readAssessments } from './assessmentList';
import { AssessScreen } from './AssessScreen';

export function AssessRoute() {
  const { user, activeInstitutionId } = useSession();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || institutionId === null) return null;
  return <Assess key={institutionId} userId={user.id} institutionId={institutionId} />;
}

function Assess({ userId, institutionId }: { userId: number; institutionId: number }) {
  const read = useCallback(
    async (db: SyncDatabase, now: Date) => ({ assessments: await readAssessments(db, { userId, institutionId, now }) }),
    [userId, institutionId],
  );
  const { state, retry } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus evaluaciones. Intenta de nuevo.' });
  return <AssessScreen state={state} onRetry={retry} />;
}
