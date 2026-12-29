// The attempt on screen (13). It is read again when something may have changed it: the clock reached a limit, the
// application came back to the foreground or a sync ended (the teacher gave more time, or it no longer counts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onSyncFinished, ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { timeLeft } from './attemptClock';
import { timeOverText } from './assessmentTexts';
import { answerQuestion, type AttemptView, markOption, openAttempt, pauseAttempt, resumeAttempt } from './attempts';

const TICK_MS = 500;
const NOT_SAVED = 'No pudimos guardar el cambio. Intenta de nuevo.';

export type AttemptState = { phase: 'loading' | 'error' | 'gone' } | { phase: 'ready'; attempt: AttemptView };

export function useAttempt(db: SyncDatabase, studentId: number, attemptId: string) {
  const [state, setState] = useState<AttemptState>({ phase: 'loading' });
  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wasVoided, setWasVoided] = useState(false);
  const shown = useRef<AttemptView | null>(null);
  const busy = useRef({ step: false, reading: false });

  /**
   * One step at a time: a second tap while the first one is being saved does nothing. Reading again never makes a step
   * wait or be lost: the database does them in the order they were asked for.
   */
  const run = useCallback(
    async (step: typeof openAttempt, answers: 0 | 1 = 0) => {
      const kind = step === openAttempt ? 'reading' : 'step';
      if (busy.current.step || busy.current[kind]) return;
      busy.current[kind] = true;
      try {
        const at = new Date();
        const before = shown.current;
        const attempt = await step(db, { studentId, attemptId, now: at });
        shown.current = attempt;
        setNow(at);
        setError(null);
        setState(attempt ? { phase: 'ready', attempt } : { phase: 'gone' });
        // Each answer and the end are sent without waiting for the next automatic sync.
        const answered = attempt && before && attempt.answered > before.answered;
        if (answered || (attempt?.isFinished && !before?.isFinished)) void requestSync();
        if (!attempt || !before) return;
        const left = timeLeft(before.clock, at);
        const onTime = answers && left.totalMs !== 0 && left.questionMs !== 0 ? 1 : 0;
        const timedOut = attempt.answered - before.answered - onTime;
        if (timedOut > 0) setNotice(timeOverText(timedOut, attempt.lastHadOption));
        else if (onTime) setNotice(null);
      } catch (err) {
        if (shown.current) setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_SAVED);
        else setState({ phase: 'error' });
      } finally {
        busy.current[kind] = false;
      }
    },
    [db, studentId, attemptId],
  );

  const reload = useCallback(() => run(openAttempt), [run]);
  const pause = useCallback(() => run(pauseAttempt), [run]);
  useEffect(() => {
    void reload();
    const stopSync = onSyncFinished((outcome) => {
      if (outcome.voidedAttempts?.includes(attemptId)) setWasVoided(true);
      void reload();
    });
    const subscription = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => {
      stopSync();
      subscription.remove();
      // However the person leaves the screen, the clock stops. If it cannot be saved, Evaluar says that it still runs.
      pauseAttempt(db, { studentId, attemptId, now: new Date() }).catch(() => undefined);
    };
  }, [db, studentId, reload, attemptId]);

  const attempt = state.phase === 'ready' && state.attempt.canGoOn ? state.attempt : null;
  const hasLimit = attempt !== null && (attempt.clock.limits.totalMs !== null || attempt.clock.limits.questionMs !== null);
  const clock = hasLimit && !attempt.clock.pausedAt ? attempt.clock : null;
  useEffect(() => {
    if (!clock) return;
    const timer = setInterval(() => {
      const at = new Date();
      setNow(at);
      const { totalMs, questionMs } = timeLeft(clock, at);
      if (totalMs === 0 || questionMs === 0) void reload();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [clock, reload]);

  return {
    state,
    now,
    notice,
    error,
    /** Its teacher voided it: it is no longer on the phone. */
    wasVoided,
    reload,
    answer: (questionId: number, optionId: number | null) =>
      run((database, step) => answerQuestion(database, step, questionId, optionId), 1),
    /** Never waits for another step nor makes one wait: the database does them in the order they were asked for. */
    mark: (questionId: number, optionId: number) =>
      markOption(db, { studentId, attemptId, now: new Date() }, questionId, optionId).catch(() => setError(NOT_SAVED)),
    pause,
    resume: () => run(resumeAttempt),
  };
}

export type AttemptSession = ReturnType<typeof useAttempt>;
