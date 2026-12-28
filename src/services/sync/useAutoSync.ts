// Mount once inside <SQLiteProvider> for a signed-in user: syncs on start, on return to the foreground and
// with backoff while offline; returns the manual "sync now" trigger.
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { ApiError } from '../api/client';
import { syncApi } from '../api/sync';
import type { SyncDatabase } from './database';
import { registerSyncRunner } from './requestSync';
import { startAutoSync } from './scheduler';
import { syncAfterChange, syncNow, type SyncDeps, type SyncOutcome } from './syncNow';

export const deviceName = () => `${Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : 'Web'} – Memora`;

export function useAutoSync({ userId, call }: { userId: number | null; call: SyncDeps['call'] }) {
  const db: SyncDatabase = useSQLiteContext();
  const auto = useRef<ReturnType<typeof startAutoSync> | null>(null);
  const callRef = useRef(call);
  callRef.current = call;

  useEffect(() => {
    if (userId === null) return;
    let signedIn = true;
    const s = startAutoSync({
      run: (afterChange) =>
        (afterChange ? syncAfterChange : syncNow)({
          db,
          api: syncApi,
          // A run still going when another account signs in must not send this person's changes as theirs.
          call: (fn) =>
            callRef.current((token) => {
              if (!signedIn) throw new ApiError(0, 'NETWORK', 'Se cerró la sesión durante la sincronización.');
              return fn(token);
            }),
          userId,
          device: deviceName(),
        }),
    });
    auto.current = s;
    const unregister = registerSyncRunner(s.syncAfterChange);
    return () => {
      signedIn = false;
      unregister();
      s.stop();
      auto.current = null;
    };
  }, [db, userId]);

  return useCallback(
    async (): Promise<SyncOutcome | null> => (auto.current ? auto.current.syncNow() : null),
    [],
  );
}
