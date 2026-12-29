// The Reto de dominio on screen (11). The clock of the question only runs while it is seen, and it is not the clock of
// the phone: changing the time of the phone neither gives nor takes any.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, PixelRatio, Platform } from 'react-native';
import { lastQuestionFeedback, mistakeFeedback, successFeedback } from '../../components/feedback';
import { ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { addTime, answerChallenge, type ChallengeOffer, type ChallengeView, openChallenge, pauseChallenge, readOffer } from './challenge';
import { type ChallengeResult, readResult } from './challengeResult';

export type ChallengeState =
  | { phase: 'loading' | 'error' | 'none' }
  /** A new one, which does not start until the person says so. */
  | { phase: 'ready'; offer: Extract<ChallengeOffer, { kind: 'new' }> }
  | { phase: 'question'; view: ChallengeView; paused: boolean; /** Option being saved. */ chosen: number | null }
  | { phase: 'done'; result: ChallengeResult };

const TICK_MS = 200;
/** The second tap of a double tap lands on the next question. */
const IGNORE_TAPS_MS = 500;
const NOT_SAVED = 'No pudimos guardar tu respuesta. Toca Continuar para intentarlo de nuevo.';
const TIME_OUT = 'Se acabó el tiempo de la pregunta anterior: esa tarjeta vuelve a repaso.';

/** Hearing the question and its options takes several times longer than reading them. The web says it is always on. */
const SCREEN_READER_SCALE = 5;
/** With a large system letter the question and its options do not fit on screen together: there is scrolling to do. */
const LARGE_LETTER_SCALE = 2;
export const isLargeLetter = (fontScale: number) => fontScale > 1.3;
export async function readTimeScale(): Promise<number> {
  if (Platform.OS !== 'web' && (await AccessibilityInfo.isScreenReaderEnabled().catch(() => false))) return SCREEN_READER_SCALE;
  return isLargeLetter(PixelRatio.getFontScale()) ? LARGE_LETTER_SCALE : 1;
}

export function useChallenge(db: SyncDatabase, studentId: number) {
  const [state, setState] = useState<ChallengeState>({ phase: 'loading' });
  const [usedMs, setUsedMs] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<ChallengeState>(state);
  /** `since`: when it started to run, by a clock that only goes forward; null while it is stopped. */
  const clock = useRef<{ before: number; since: number | null; shownAt: number }>({ before: 0, since: null, shownAt: 0 });
  /** The screen is not being seen: nothing may run. */
  const away = useRef(false);
  const busy = useRef(false);
  const working = useRef<Promise<void>>(Promise.resolve());

  const read = useCallback(() => {
    const { before, since } = clock.current;
    return before + (since === null ? 0 : performance.now() - since);
  }, []);
  const stop = useCallback(() => {
    clock.current = { ...clock.current, before: read(), since: null };
  }, [read]);

  const show = useCallback((next: ChallengeState) => {
    latest.current = next;
    setState(next);
  }, []);

  /** Shows a question, running unless it is paused or nobody is looking. Without one, the challenge is over. */
  const showView = useCallback(
    async (view: ChallengeView | null, paused = false) => {
      if (!view || (!view.question && view.answered === 0)) return show({ phase: 'none' });
      if (!view.question) {
        const result = await readResult(db, studentId, view.challengeId);
        void requestSync();
        return show({ phase: 'done', result });
      }
      const isPaused = paused || away.current;
      const at = performance.now();
      clock.current = { before: view.question.usedMs, since: isPaused ? null : at, shownAt: at };
      setUsedMs(view.question.usedMs);
      show({ phase: 'question', view, paused: isPaused, chosen: null });
    },
    [db, studentId, show],
  );

  /** One thing at a time: a second tap while the first one is being saved does nothing. */
  const run = useCallback((work: () => Promise<void>): Promise<void> => {
    if (busy.current) return Promise.resolve();
    busy.current = true;
    working.current = work().finally(() => {
      busy.current = false;
    });
    return working.current;
  }, []);

  /** What could not be saved stays on screen, stopped where it was. */
  const fail = useCallback(
    (err: unknown, view: ChallengeView, used: number) => {
      setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_SAVED);
      return showView({ ...view, question: { ...view.question!, usedMs: used } }, true);
    },
    [showView],
  );

  const open = useCallback(
    () =>
      run(async () => {
        try {
          const view = await openChallenge(db, { studentId, now: new Date(), timeScale: await readTimeScale() });
          // One that was left halfway waits until the person is ready.
          await showView(view, view !== null && (view.answered > 0 || (view.question?.usedMs ?? 0) > 0));
        } catch {
          show({ phase: 'error' });
        }
      }),
    [db, studentId, run, show, showView],
  );

  /** What is on screen first: a new one waits for "Empezar ahora" and one left halfway, for "Continuar". */
  const prepare = useCallback(async () => {
    const offer = await readOffer(db, { studentId, now: new Date(), timeScale: await readTimeScale() }).catch(() => undefined);
    if (offer?.kind === 'new') {
      clock.current.shownAt = performance.now();
      show({ phase: 'ready', offer });
    } else if (offer === undefined) show({ phase: 'error' });
    else await open();
  }, [db, studentId, open, show]);
  /** The second tap of a double tap on the card in Hoy must not start it. */
  const start = useCallback(async () => {
    if (performance.now() - clock.current.shownAt >= IGNORE_TAPS_MS) await open();
  }, [open]);

  const answer = useCallback(
    (optionId: number | null) =>
      run(async () => {
        const current = latest.current;
        if (current.phase !== 'question' || current.paused || !current.view.question) return;
        if (optionId !== null && performance.now() - clock.current.shownAt < IGNORE_TAPS_MS) return;
        stop();
        const used = read();
        const { view } = current;
        show({ ...current, chosen: optionId });
        try {
          const step = { studentId, challengeId: view.challengeId, now: new Date() };
          const next = await answerChallenge(db, step, { cardId: view.question!.cardId, optionId, usedMs: used });
          setError(null);
          const timedOut = used >= view.question!.limitMs;
          setNotice(timedOut ? TIME_OUT : null);
          if (next && next.answered > view.answered) {
            if (next.confirmed > view.confirmed) successFeedback();
            else mistakeFeedback();
            if (next.answered === next.total - 1) lastQuestionFeedback();
          }
          await showView(next);
        } catch (err) {
          await fail(err, view, used);
        }
      }),
    [db, studentId, run, read, stop, show, showView, fail],
  );

  /** The clock stops now; it is saved after the answer that is being saved, if any. */
  const pause = useCallback(() => {
    stop();
    return working.current.then(() =>
      run(async () => {
        const current = latest.current;
        if (current.phase !== 'question' || current.paused || !current.view.question) return;
        stop();
        const used = read();
        const { view } = current;
        try {
          const step = { studentId, challengeId: view.challengeId, now: new Date() };
          const next = await pauseChallenge(db, step, { cardId: view.question!.cardId, usedMs: used });
          setNotice(next && next.answered > view.answered ? TIME_OUT : null);
          await showView(next, true);
        } catch (err) {
          await fail(err, view, used);
        }
      }),
    );
  }, [db, studentId, run, read, stop, showView, fail]);

  /** Goes on where it was, maybe with more time for this question. */
  const resume = useCallback(
    (withMoreTime: boolean) =>
      run(async () => {
        const current = latest.current;
        if (current.phase !== 'question' || !current.paused) return;
        try {
          const step = { studentId, challengeId: current.view.challengeId, now: new Date() };
          const view = withMoreTime ? await addTime(db, step) : current.view;
          setError(null);
          await showView(view);
        } catch (err) {
          await fail(err, current.view, read());
        }
      }),
    [db, studentId, run, read, showView, fail],
  );

  useEffect(() => {
    away.current = false;
    void prepare();
    const subscription = AppState.addEventListener('change', (s) => {
      away.current = s !== 'active';
      if (away.current) void pause();
    });
    return () => {
      subscription.remove();
      away.current = true;
      // Every answer is already on the phone; leaving halfway sends them without waiting for the next automatic sync. One
      // that is over was already sent.
      void pause().then(() => (latest.current.phase === 'question' ? requestSync() : undefined));
    };
  }, [prepare, pause]);

  const running = state.phase === 'question' && !state.paused && state.chosen === null ? state.view.question : null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const used = read();
      setUsedMs(used);
      if (used >= running.limitMs) void answer(null);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [running, read, answer]);

  return { state, usedMs, notice, error, prepare, start, answer, pause, resume };
}

export type ChallengeSession = ReturnType<typeof useChallenge>;
