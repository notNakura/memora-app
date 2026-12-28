// Inicio (6) is read again every time it gets the focus (back from a review), after every sync and when the
// application returns to the foreground, maybe on another day. Until the first sync ends, it is loading.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { isSyncing, lastSyncOutcome, onSyncFinished, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { institutionDownload } from '../decks/deckList';
import { MAX_WAIT_MS } from '../decks/useDeckLists';
import type { Loaded } from '../teacher/parts';
import { loadToday, type TodayData } from './todayData';

const NOT_DOWNLOADED = 'No pudimos descargar tus datos. Revisa tu conexión a internet e intenta de nuevo.';
const SERVER_FAILED = 'No pudimos descargar tus datos: el servidor de Memora tuvo un problema. Intenta de nuevo en unos minutos.';
const NOT_READ = 'No pudimos leer tu repaso de hoy. Intenta de nuevo.';

/** `institutionIds`: the ones where the person is a student. */
export function useToday(userId: number, institutionIds: number[], activeInstitutionId: number) {
  const db: SyncDatabase = useSQLiteContext();
  const [state, setState] = useState<Loaded<TodayData & { at: Date }>>({ status: 'loading' });
  const latest = useRef(0);
  const ids = institutionIds.join(',');

  const reload = useCallback(async () => {
    const id = ++latest.current;
    const show = (next: typeof state) => {
      if (id === latest.current) setState(next);
    };
    try {
      const download = await institutionDownload(db, { userId, institutionId: activeInstitutionId }, isSyncing(db));
      if (download === 'waiting') return show({ status: 'loading' });
      if (download === 'failed') {
        const serverFailed = lastSyncOutcome(db)?.offline === false;
        return show({ status: 'error', message: serverFailed ? SERVER_FAILED : NOT_DOWNLOADED });
      }
      const at = new Date();
      const data = await loadToday(db, { userId, institutionIds: ids.split(',').map(Number), activeInstitutionId, now: at });
      show({ status: 'ready', data: { ...data, at } });
    } catch {
      show({ status: 'error', message: NOT_READ });
    }
  }, [db, userId, ids, activeInstitutionId]);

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

  return { state, retry };
}
