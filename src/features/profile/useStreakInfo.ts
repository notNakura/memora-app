// Streak of Ajustes y cuenta (23), read again after freezing it, after every sync, at midnight and when the
// application returns to the foreground, maybe on another day. Null until the first review.
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { freezeTomorrow, getStreak, type Streak } from '../../services/review';
import { onSyncFinished, requestSync } from '../../services/sync';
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
    let midnight: ReturnType<typeof setTimeout>;
    const waitForTomorrow = () => {
      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      clearTimeout(midnight);
      midnight = setTimeout(() => {
        refresh();
        waitForTomorrow();
      }, tomorrow.getTime() - now.getTime());
    };
    refresh();
    waitForTomorrow();
    const stop = onSyncFinished(refresh);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      refresh();
      waitForTomorrow(); // The timer does not run in the background.
    });
    return () => {
      current = false;
      clearTimeout(midnight);
      stop();
      subscription.remove();
    };
  }, [reload]);

  // If it cannot be saved nothing changes, and the button stays there to try again.
  const freeze = useCallback(async () => {
    if (userId === null) return;
    const saved = await freezeTomorrow(db, userId, new Date()).then(() => true, () => false);
    await reload().catch(() => undefined);
    if (saved) void requestSync();
  }, [db, userId, reload]);

  return { streak, freeze };
}
