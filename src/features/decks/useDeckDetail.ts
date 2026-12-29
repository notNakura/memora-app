// State of Detalle del mazo (18): first what is on the phone, then the server's version when there is a connection.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { type DeckDetail, withDeadline } from '../../services/api/decks';
import { isSyncing, lastSyncOutcome, newRecordId, onSyncFinished, ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { errorMessage } from '../teacher/texts';
import {
  addDeck, contentOf, copyClientId, type DeckContent, type DeckScope, type DeckStudy, forgetCopy, isPersonal, readLocalDeck, removeDeck,
  saveExamDate,
} from './deckDetail';

export type DeckClient = {
  detail(deckId: number): Promise<DeckDetail>;
  /** Returns the id of the copy. */
  copy(deckId: number, clientId: string): Promise<number>;
  rename(deckId: number, name: string): Promise<unknown>;
  delete(deckId: number, isPersonal: boolean): Promise<void>;
};

export const DETAIL_TEXTS = {
  offline: 'Sin conexión: ves la copia guardada en este teléfono.',
  notDownloaded: 'Este mazo no está en tu teléfono. Conéctate a internet para verlo.',
  personalGone: 'Lo eliminaste desde otro teléfono.',
  gone: 'Su autor lo eliminó o dejó de compartirlo contigo. Si lo estabas estudiando, tu progreso se conserva.',
  hidden: 'Un administrador lo ocultó. Si lo estabas estudiando, tu progreso se conserva.',
  copyOffline: 'Para copiar un mazo necesitas conexión a internet. Intenta de nuevo: no se creará una copia repetida.',
  copyInterrupted: 'No pudimos terminar la copia. Toca Crear copia otra vez.',
  deleteOffline: 'Para eliminar un mazo necesitas conexión a internet. El mazo no se ha eliminado.',
  removed: 'Lo quitamos de tus mazos. Tu progreso se conserva.',
};

const NAME_MAX = 100;
/** The copy is told apart from the original in the lists. A cut emoji would not be saved. */
export const copyName = (name: string) => `Copia de ${name}`.slice(0, NAME_MAX).replace(/[\uD800-\uDBFF]$/, '');

export type DeckView =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** The person can no longer see it. */
  | { status: 'gone'; message: string }
  | {
      status: 'ready';
      content: DeckContent;
      study: DeckStudy;
      /** Its cards are on the phone, are being downloaded, or will be when there is a connection. */
      download: 'done' | 'running' | 'waiting';
      /** Why the server's version is not shown. */
      warning: string | null;
    };

/** Where the message is shown: with Agregar, in the sheet of the copy, or with the other actions. */
type About = 'add' | 'copy' | 'deck';

const isNetwork = (err: unknown) => err instanceof ApiError && err.code === 'NETWORK';
const goneMessage = (err: unknown) => {
  if (!(err instanceof ApiError)) return null;
  if (err.code === 'DECK_NOT_FOUND') return DETAIL_TEXTS.gone;
  return err.code === 'DECK_HIDDEN' ? DETAIL_TEXTS.hidden : null;
};

export function useDeckDetail(db: SyncDatabase, scope: DeckScope, client: DeckClient) {
  const { userId, institutionId, role, deckId } = scope;
  const [view, setView] = useState<DeckView>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ about: About; tone: 'info' | 'error'; text: string } | null>(null);
  const [copyId, setCopyId] = useState<number | null>(null);
  const clientRef = useRef(client);
  clientRef.current = client;
  /** What is shown: the server's version wins, and a sync that drops the deck from the phone does not blank it. */
  const content = useRef<{ value: DeckContent; fromServer: boolean } | null>(null);
  const warning = useRef<string | null>(null);
  /** Settled: asking again would sync, which asks again. */
  const gone = useRef(false);
  const deleting = useRef(false);

  /** Returns whether the phone already knows that nobody can study it. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const local = await readLocalDeck(db, { userId, institutionId, role, deckId });
    if (local.removed) {
      setView({ status: 'gone', message: local.removed === 'hidden' ? DETAIL_TEXTS.hidden : DETAIL_TEXTS.gone });
      return true;
    }
    if (local.content && !content.current?.fromServer) content.current = { value: local.content, fromServer: false };
    if (!content.current || gone.current) return false;
    if (isPersonal(content.current.value)) {
      if (!local.content) {
        // Deleted from another phone. Here, the screen closes by itself.
        if (!deleting.current) setView({ status: 'gone', message: DETAIL_TEXTS.personalGone });
        return true;
      }
      warning.current = lastSyncOutcome(db)?.offline ? DETAIL_TEXTS.offline : null;
    }
    setView({
      status: 'ready',
      content: content.current.value,
      study: local.study,
      download: local.content ? 'done' : isSyncing(db) ? 'running' : 'waiting',
      warning: warning.current,
    });
    return false;
  }, [db, userId, institutionId, role, deckId]);

  const showGone = (text: string) => {
    gone.current = true;
    setView({ status: 'gone', message: text });
    // Takes it off the phone and off the lists.
    void requestSync();
  };

  const load = useCallback(async () => {
    setView((shown) => (shown.status === 'ready' ? shown : { status: 'loading' }));
    try {
      const removed = await refresh();
      // The phone has all there is to know of a personal deck, and the server shows it to nobody else.
      if (content.current && isPersonal(content.current.value)) return;
      try {
        content.current = { value: contentOf(await clientRef.current.detail(deckId)), fromServer: true };
        warning.current = null;
      } catch (err) {
        const goneText = goneMessage(err);
        if (goneText) return showGone(goneText);
        // Without connection, what the phone knows stands.
        if (removed && isNetwork(err)) return;
        warning.current = isNetwork(err) ? DETAIL_TEXTS.offline : errorMessage(err);
        if (!content.current) {
          return setView({ status: 'error', message: isNetwork(err) ? DETAIL_TEXTS.notDownloaded : errorMessage(err) });
        }
      }
      await refresh();
    } catch (err) {
      setView({ status: 'error', message: errorMessage(err) });
    }
  }, [refresh, deckId]);

  useEffect(() => void load(), [load]);
  useEffect(
    () =>
      onSyncFinished((outcome) => {
        const outdated = !content.current || warning.current !== null;
        // The connection is back: the server's version can replace the copy of the phone.
        if (outdated && !outcome.offline && !gone.current) void load();
        else void refresh().catch(() => undefined);
      }),
    [load, refresh],
  );

  /** Resolves to whether it worked; the message says why it did not. */
  const run = async (work: () => Promise<string | null>, about: About = 'deck'): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ about, tone: 'info', text });
      return true;
    } catch (err) {
      const goneText = goneMessage(err);
      if (goneText) showGone(goneText);
      else setMessage({ about, tone: 'error', text: err instanceof ReadOnlyInstitutionError ? err.message : errorMessage(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Saved on the phone first; the sync is not awaited because without connection it is sent later. */
  const change = (write: () => Promise<unknown>, done: string | null = null, about?: About) =>
    run(async () => {
      await write();
      void requestSync();
      await refresh();
      return done;
    }, about);

  /** The server copies the name too, so it is changed afterwards; a retry gets the same copy until that is done. */
  const copy = (name: string) =>
    run(async () => {
      const clientId = await copyClientId(db, scope, newRecordId);
      try {
        const id = await clientRef.current.copy(deckId, clientId);
        await clientRef.current.rename(id, copyName(name));
        await forgetCopy(db, clientId);
        setCopyId(id);
        void requestSync();
        return null;
      } catch (err) {
        if (isNetwork(err)) throw new ApiError(0, 'NETWORK', DETAIL_TEXTS.copyOffline);
        if (err instanceof ApiError && err.code === 'CLIENT_ID_USED') {
          // That copy was made and deleted since: the next try is a new one.
          await forgetCopy(db, clientId);
          throw new ApiError(err.status, err.code, DETAIL_TEXTS.copyInterrupted);
        }
        throw err;
      }
    }, 'copy');

  /** Deletes an own deck. Resolves to why it could not be done, or null when it is deleted. */
  const deleteDeck = async (): Promise<string | null> => {
    setBusy(true);
    deleting.current = true;
    try {
      await clientRef.current.delete(deckId, content.current !== null && isPersonal(content.current.value));
    } catch (err) {
      // Not found is a retry after a lost answer: it was already deleted.
      if (!(err instanceof ApiError && err.code === 'DECK_NOT_FOUND')) {
        setBusy(false);
        deleting.current = false;
        return isNetwork(err) ? DETAIL_TEXTS.deleteOffline : errorMessage(err);
      }
    }
    await withDeadline(requestSync()).catch(() => undefined);
    setBusy(false);
    return null;
  };

  return {
    view,
    busy,
    message,
    /** Deck created by "Copiar", or null. */
    copyId,
    retry: load,
    add: () => change(() => addDeck(db, scope), null, 'add'),
    remove: () => change(() => removeDeck(db, scope), DETAIL_TEXTS.removed),
    setExamDate: (date: string | null) => change(() => saveExamDate(db, scope, date)),
    copy,
    deleteDeck,
  };
}
