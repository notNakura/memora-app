// Streak of Ajustes y cuenta (23), read again after freezing it, after every sync and when the
// application returns to the foreground, maybe on another day. Null until the first review.
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { freezeTomorrow, getStreak, type Streak } from '../../services/review';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';

export function useStreakInfo(): { streak: Streak | null; freeze: () => Promise<void> } {
  const db: SyncDatabase = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [streak, setStreak] = useState<Streak | null>(null);

  const reload = useCallback(async () => {
    if (userId !== null) setStreak(await getStreak(db, userId, new Date()));
  }, [db, userId]);

  useEffect(() => {
    let current = true;
    const refresh = () => {
      if (current) reload().catch(() => undefined);
    };
    refresh();
    const stop = onSyncFinished(refresh);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      current = false;
      stop();
      subscription.remove();
    };
  }, [reload]);

  // If it cannot be saved nothing changes, and the button stays there to try again.
  const freeze = useCallback(async () => {
    if (userId === null) return;
    await freezeTomorrow(db, userId, new Date()).catch(() => undefined);
    await reload().catch(() => undefined);
  }, [db, userId, reload]);

  return { streak, freeze };
}
