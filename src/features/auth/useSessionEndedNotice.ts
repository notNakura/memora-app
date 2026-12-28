// What the access screen (01) says when the session ended by itself: why the person is there, and that what they had not
// sent is still on the phone (docs/07_sincronizacion.md).
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import type { SyncDatabase } from '../../services/sync/database';
import { countPending } from '../../services/sync/pending';
import { useSession } from './session';

export const SESSION_ENDED = 'Tu sesión terminó. Inicia sesión de nuevo.';
export const unsentText = (n: number) =>
  n === 1
    ? 'Tienes 1 cambio sin enviar: está guardado en este teléfono y se enviará cuando entres aquí con tu cuenta.'
    : `Tienes ${n} cambios sin enviar: están guardados en este teléfono y se enviarán cuando entres aquí con tu cuenta.`;

/** The account that used the phone last: every session syncs as soon as it opens. */
const lastAccount = async (db: SyncDatabase) =>
  (await db.getFirstAsync<{ id: number }>('SELECT user_id AS id FROM sync_log ORDER BY sync_id DESC LIMIT 1', []))?.id ?? null;

export function useSessionEndedNotice(): string | null {
  const db: SyncDatabase = useSQLiteContext();
  const { ended } = useSession();
  const [unsent, setUnsent] = useState(0);
  useEffect(() => {
    setUnsent(0);
    if (!ended) return;
    let current = true;
    const count = async () => {
      const userId = ended.userId ?? (await lastAccount(db));
      const pending = userId === null ? 0 : (await countPending(db, userId)).unsent;
      if (current) setUnsent(pending);
    };
    count().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [db, ended]);
  if (!ended) return null;
  return unsent > 0 ? `${SESSION_ENDED} ${unsentText(unsent)}` : SESSION_ENDED;
}
