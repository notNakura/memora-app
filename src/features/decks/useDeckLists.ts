// Deck lists of Mazos (17): read again every time the tab gets the focus and after every finished sync.
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { onSyncFinished } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import type { Loaded } from '../teacher/parts';
import { readDeckLists, type DeckLists, type DeckRole } from './deckList';

export function useDeckLists(userId: number, institutionId: number, role: DeckRole) {
  const db: SyncDatabase = useSQLiteContext();
  const [state, setState] = useState<Loaded<DeckLists>>({ status: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await readDeckLists(db, { userId, institutionId, role });
      if (id === latest.current) setState({ status: 'ready', data });
    } catch {
      if (id === latest.current) setState({ status: 'error', message: 'No pudimos leer tus mazos. Intenta de nuevo.' });
    }
  }, [db, userId, institutionId, role]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useEffect(() => onSyncFinished(() => void reload()), [reload]);

  return { state, reload };
}
