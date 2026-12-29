// Data of a tab of the student, read from the local database: again every time the tab gets the focus, after every sync
// and when the application returns to the foreground, maybe on another day. Until the first sync ends, it is loading.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isSyncing, lastSyncOutcome, onSyncFinished, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { institutionDownload } from '../decks/deckList';
import { MAX_WAIT_MS } from '../decks/useDeckLists';
import type { Loaded } from '../teacher/parts';

const NOT_DOWNLOADED = 'No pudimos descargar tus datos. Revisa tu conexión a internet e intenta de nuevo.';
const SERVER_FAILED = 'No pudimos descargar tus datos: el servidor de Memora tuvo un problema. Intenta de nuevo en unos minutos.';

type Input<T> = {
  userId: number;
  /** Null for who studies without an institution. */
  institutionId: number | null;
  /** Keep it with useCallback: a new function reads the data again. */
  read: (db: SyncDatabase, now: Date) => Promise<T>;
  /** Shown when `read` fails. */
  notRead: string;
};

/** `at`: when it was read; the texts about time follow it. */
export function useInstitutionData<T>({ userId, institutionId, read, notRead }: Input<T>) {
  const db: SyncDatabase = useSQLiteContext();
  const [state, setState] = useState<Loaded<T & { at: Date }>>({ status: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    const show = (next: Loaded<T & { at: Date }>) => {
      if (id === latest.current) setState(next);
    };
    try {
      const download = await institutionDownload(db, { userId, institutionId }, isSyncing(db));
      if (download === 'waiting') return show({ status: 'loading' });
      if (download === 'failed') {
        const serverFailed = lastSyncOutcome(db)?.offline === false;
        return show({ status: 'error', message: serverFailed ? SERVER_FAILED : NOT_DOWNLOADED });
      }
      const at = new Date();
      const data = await read(db, at);
      show({ status: 'ready', data: { ...data, at } });
    } catch {
      show({ status: 'error', message: notRead });
    }
  }, [db, userId, institutionId, read, notRead]);

  const retry = useCallback(async () => {
    setState({ status: 'loading' });
    await requestSync();
    await reload();
  }, [reload]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useEffect(() => {
    const stopSync = onSyncFinished(() => void reload());
    const subscription = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => {
      stopSync();
      subscription.remove();
    };
  }, [reload]);

  const loading = state.status === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setState({ status: 'error', message: NOT_DOWNLOADED }), MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  return { state, retry, reload };
}
