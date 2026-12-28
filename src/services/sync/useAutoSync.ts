// Mount once inside <SQLiteProvider> for a signed-in user: syncs on start, on return to the foreground and
// with backoff while offline; returns the manual "sync now" trigger.
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { syncApi } from '../api/sync';
import { forgetOtherAccounts, syncImages } from '../cardImages';
import type { SyncDatabase } from './database';
import { registerSyncRunner } from './requestSync';
import { startAutoSync } from './scheduler';
import { syncAfterChange, syncNow, type SyncDeps, type SyncOutcome } from './syncNow';

export const deviceName = () => `${Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : 'Web'} – Memora`;

type Input = {
  userId: number | null;
  call: SyncDeps['call'];
  /** Ends the attempts of the person whose time ran out, maybe with the application closed. Returns whether any did. */
  settle: (db: SyncDatabase, userId: number) => Promise<boolean>;
};

export function useAutoSync({ userId, call, settle }: Input) {
  const db: SyncDatabase = useSQLiteContext();
  const auto = useRef<ReturnType<typeof startAutoSync> | null>(null);
  const callRef = useRef(call);
  callRef.current = call;
  const settleRef = useRef(settle);
  settleRef.current = settle;

  useEffect(() => {
    if (userId === null) return;
    forgetOtherAccounts(userId);
    const s = startAutoSync({
      run: async (afterChange) => {
        const deps: SyncDeps = { db, api: syncApi, call: (fn, owner) => callRef.current(fn, owner), userId, device: deviceName() };
        const outcome = await (afterChange ? syncAfterChange : syncNow)(deps);
        // The cards of the phone are theirs. Not awaited: the images go on their own.
        if (!outcome.error) void syncImages(db, deps.call, userId).catch(() => undefined);
        // After the download, which may bring more time from the teacher; also without a connection.
        const ended = await settleRef.current(db, userId).catch(() => false);
        return ended ? syncNow(deps) : outcome;
      },
    });
    auto.current = s;
    const unregister = registerSyncRunner(s.syncAfterChange);
    return () => {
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
