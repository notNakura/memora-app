// Progreso (15) connected to the session, the local database and Expo Router.
import { type Href, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { masteredUnitsStore } from '../../services/masteredUnitsStore';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useOpenOnce } from '../decks/routes';
import { useInstitutionData } from '../shell/useInstitutionData';
import { loadProgress } from './progressData';
import { ProgressScreen } from './ProgressScreen';

export function ProgressRoute() {
  const { user, activeInstitutionId } = useSession();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || institutionId === null) return null;
  return <Progress key={institutionId} userId={user.id} institutionId={institutionId} />;
}

function Progress({ userId, institutionId }: { userId: number; institutionId: number }) {
  const router = useRouter();
  const open = useOpenOnce();
  const read = useCallback(
    async (db: SyncDatabase, now: Date) => {
      const seen = await masteredUnitsStore.get(userId).catch(() => []);
      return loadProgress(db, { userId, institutionId, now, hasSeenMastered: seen.length > 0 });
    },
    [userId, institutionId],
  );
  const { state, retry } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tu progreso. Intenta de nuevo.' });
  return (
    <ProgressScreen
      state={state}
      onRetry={retry}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/student' as Href))}
      onReview={() => open('/review' as Href)}
      onOpenDecks={() => router.dismissTo('/student/decks' as Href)}
    />
  );
}
