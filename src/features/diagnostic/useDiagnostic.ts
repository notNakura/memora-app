// The diagnostic of a deck on screen (8). Leaving it, in any way, ends it: it is presented only once.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { onSyncFinished, ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useActiveTimer } from '../review/useActiveTimer';
import { answerDiagnostic, type DiagnosticView, endDiagnostic, onScreen, openDiagnostic } from './diagnostic';

export type DiagnosticState =
  /** gone: it was presented on another phone, the deck changed or its institution was suspended. */
  | { phase: 'loading' | 'error' | 'gone' }
  | { phase: 'question' | 'done'; view: DiagnosticView };

const NOT_SAVED = 'No pudimos guardar tu respuesta. Intenta de nuevo.';

const stateOf = (view: DiagnosticView | null): DiagnosticState => {
  if (view?.question) return { phase: 'question', view };
  return view?.isFinished && view.startedHere ? { phase: 'done', view } : { phase: 'gone' };
};

export function useDiagnostic(db: SyncDatabase, studentId: number, deckId: number) {
  const [state, setState] = useState<DiagnosticState>({ phase: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const attemptId = useRef<string | null>(null);
  const busy = useRef(false);
  const { restart, read } = useActiveTimer();

  const open = useCallback(async () => {
    try {
      const view = await openDiagnostic(db, { studentId, now: new Date() }, deckId);
      attemptId.current = view?.attemptId ?? null;
      setState(stateOf(view));
    } catch (err) {
      setState({ phase: err instanceof ReadOnlyInstitutionError ? 'gone' : 'error' });
    }
  }, [db, studentId, deckId]);

  const end = useCallback(async () => {
    const id = attemptId.current;
    if (id === null || !(await endDiagnostic(db, { studentId, attemptId: id, now: new Date() }))) return;
    void requestSync();
  }, [db, studentId]);

  useFocusEffect(
    useCallback(() => {
      onScreen.add(deckId);
      void open();
      // The server may have refused it.
      const stopSync = onSyncFinished(() => void open());
      return () => {
        stopSync();
        onScreen.delete(deckId);
        // If it fails, the next sync ends it.
        void end().catch(() => undefined);
      };
    }, [deckId, open, end]),
  );

  const questionId = state.phase === 'question' ? state.view.question!.questionId : null;
  useEffect(() => {
    if (questionId !== null) restart();
  }, [questionId, restart]);

  /** One at a time: a second tap while the first one is being saved does nothing. */
  const answer = async (optionId: number | null) => {
    if (busy.current || state.phase !== 'question' || questionId === null) return;
    busy.current = true;
    try {
      const step = { studentId, attemptId: state.view.attemptId, now: new Date() };
      const next = stateOf(await answerDiagnostic(db, step, { questionId, optionId, timeMs: read() }));
      setError(null);
      setState(next);
      if (next.phase === 'done') void requestSync();
    } catch (err) {
      setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_SAVED);
    } finally {
      busy.current = false;
    }
  };

  return { state, error, retry: open, answer, end };
}

export type DiagnosticSession = ReturnType<typeof useDiagnostic>;
