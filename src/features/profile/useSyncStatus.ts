// Sync status of Perfil (21): the latest sync_log row and the
// pending_change count of the signed-in account, read again after every finished sync. "Sincronizar" asks for one
// to the automatic sync of the signed-in person (SyncRunner).
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { countPending, onSyncFinished, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import type { SyncStatus } from './preferences';

/** SQLite CURRENT_TIMESTAMP is UTC "YYYY-MM-DD HH:MM:SS"; the screen needs an ISO date with its zone. */
const toIsoUtc = (value: string) => (/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`);

async function readStatus(db: SyncDatabase, userId: number): Promise<Omit<SyncStatus, 'syncing'>> {
  const last = await db.getFirstAsync<{ occurred_at: string; result: string }>(
    'SELECT occurred_at, result FROM sync_log WHERE user_id = ? ORDER BY sync_id DESC LIMIT 1',
    [userId],
  );
  const success = await db.getFirstAsync<{ occurred_at: string }>(
    "SELECT occurred_at FROM sync_log WHERE user_id = ? AND result = 'success' ORDER BY sync_id DESC LIMIT 1",
    [userId],
  );
  const pending = await countPending(db, userId);
  return {
    // sync_log has no "offline" flag: a failed latest run is shown as "Sin conexión".
    online: last?.result !== 'failed',
    pendingChanges: pending.total,
    pendingReviews: pending.reviews,
    lastSyncedAt: success ? toIsoUtc(success.occurred_at) : null,
  };
}

export function useSyncStatus(): { status: SyncStatus; sync: () => Promise<void> } {
  const db: SyncDatabase = useSQLiteContext();
  const { user } = useSession();
  const [status, setStatus] = useState<SyncStatus>({ online: true, pendingChanges: 0, pendingReviews: 0, lastSyncedAt: null, syncing: false });

  const userId = user?.id;

  const refresh = useCallback(async () => {
    if (userId === undefined) return;
    try {
      const read = await readStatus(db, userId);
      setStatus((current) => ({ ...current, ...read }));
    } catch {
      // A database that is not ready keeps the previous status.
    }
  }, [db, userId]);

  useEffect(() => {
    refresh();
    return onSyncFinished(() => {
      refresh();
    });
  }, [refresh]);

  const sync = useCallback(async () => {
    setStatus((current) => ({ ...current, syncing: true }));
    try {
      await requestSync();
    } finally {
      setStatus((current) => ({ ...current, syncing: false }));
      await refresh();
    }
  }, [refresh]);

  return { status, sync };
}
