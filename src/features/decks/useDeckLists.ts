// Deck lists of Mazos (17): read again every time the tab gets the focus and after every finished sync.
// Until the first sync brings the institution's data, it is loading instead of saying there are no decks.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type DraftSummary, isSyncing, lastSyncOutcome, listDrafts, onSyncFinished, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import type { Loaded } from '../teacher/parts';
import { readFormSubjects } from './deckForm';
import { institutionDownload, readDeckLists, type DeckLists, type DeckRole } from './deckList';

export type MyDecks = DeckLists & {
  drafts: DraftSummary[];
  /** False when a student without decks has no subject to create one of: no section, or only archived ones. */
  canCreate?: boolean;
};

/** A connection that never answers must not keep the screen loading. */
export const MAX_WAIT_MS = 20_000;
export const NOT_DOWNLOADED = 'No pudimos descargar tus mazos. Revisa tu conexión a internet e intenta de nuevo.';
export const SERVER_FAILED = 'No pudimos descargar tus mazos: el servidor de Memora tuvo un problema. Intenta de nuevo en unos minutos.';
const NOT_READ = 'No pudimos leer tus mazos. Intenta de nuevo.';

export function useDeckLists(userId: number, institutionId: number, role: DeckRole) {
  const db: SyncDatabase = useSQLiteContext();
  const [state, setState] = useState<Loaded<MyDecks>>({ status: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    const show = (next: Loaded<MyDecks>) => {
      if (id === latest.current) setState(next);
    };
    try {
      // Asked before reading: a sync that ends in between reloads the lists again.
      const download = await institutionDownload(db, { userId, institutionId }, isSyncing(db));
      if (download === 'waiting') return show({ status: 'loading' });
      if (download === 'failed') {
        const serverFailed = lastSyncOutcome(db)?.offline === false;
        return show({ status: 'error', message: serverFailed ? SERVER_FAILED : NOT_DOWNLOADED });
      }
      const lists = await readDeckLists(db, { userId, institutionId, role });
      const isEmptyStudent = role === 'student' && lists.mine.length === 0;
      const canCreate = !isEmptyStudent || (await readFormSubjects(db, { userId, institutionId, role })).length > 0;
      show({ status: 'ready', data: { ...lists, canCreate, drafts: await listDrafts(db, { userId, institutionId }) } });
    } catch {
      show({ status: 'error', message: NOT_READ });
    }
  }, [db, userId, institutionId, role]);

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
  useEffect(() => onSyncFinished(() => void reload()), [reload]);

  const loading = state.status === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setState({ status: 'error', message: NOT_DOWNLOADED }), MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  return { state, retry, reload };
}
