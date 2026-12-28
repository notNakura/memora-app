// Screens 9 and 10 connected to the local database, the session and Expo Router.
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { ReviewScreen } from './ReviewScreen';
import { useReviewSession } from './useReviewSession';

export function ReviewRoute() {
  const { user } = useSession();
  return user ? <Review userId={user.id} /> : null;
}

function Review({ userId }: { userId: number }) {
  const db: SyncDatabase = useSQLiteContext();
  const router = useRouter();
  const session = useReviewSession(db, userId);

  // Every answer is already on the phone; leaving sends them without waiting for the next automatic sync, which tries
  // again if this one fails.
  useEffect(() => () => void requestSync(), []);

  return <ReviewScreen session={session} onExit={() => (router.canGoBack() ? router.back() : router.replace('/student'))} />;
}
