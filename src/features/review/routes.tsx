// Screens 9 and 10 connected to the local database, the session and Expo Router.
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { ReviewStart } from '../diagnostic/ReviewStart';
import { ReviewScreen } from './ReviewScreen';
import { useReviewSession } from './useReviewSession';

export function ReviewRoute() {
  const { user } = useSession();
  const router = useRouter();
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student'));
  if (!user) return null;
  return (
    <ReviewStart userId={user.id} onExit={exit}>
      <Review userId={user.id} onExit={exit} />
    </ReviewStart>
  );
}

function Review({ userId, onExit }: { userId: number; onExit: () => void }) {
  const db: SyncDatabase = useSQLiteContext();
  const session = useReviewSession(db, userId);

  // Every answer is already on the phone; leaving sends them without waiting for the next automatic sync, which tries
  // again if this one fails.
  useEffect(() => () => void requestSync(), []);

  return <ReviewScreen session={session} onExit={onExit} />;
}
