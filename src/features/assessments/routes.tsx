// Evaluar (12), Presentar evaluación (13), Resultados (14) and its reinforcement plan connected to the session, the local database and Expo Router.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { readRejections } from '../../services/sync/refusedAttempts';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useOpenOnce } from '../decks/routes';
import { ReviewScreen } from '../review/ReviewScreen';
import { useReviewSession } from '../review/useReviewSession';
import { type InProgress, useInProgress } from '../shell/inProgress';
import { useInstitutionData } from '../shell/useInstitutionData';
import { nextChange, readAssessments, withRetakes } from './assessmentList';
import { AssessScreen } from './AssessScreen';
import { settleAttempts, startAttempt } from './attempts';
import { readResults } from './attemptResults';
import { AttemptScreen } from './AttemptScreen';
import { ResultsScreen } from './ResultsScreen';
import { sessionDay } from './assessmentTexts';
import { PlanEnd } from './PlanEnd';
import { useAttempt } from './useAttempt';

const REFUSED = {
  upcoming: 'Esta evaluación todavía no abre.',
  closed: 'Esta evaluación ya cerró.',
  unavailable: 'Esta evaluación ya no está disponible.',
};
/** Taps this soon after the results appear are ignored. */
const IGNORE_TAPS_MS = 500;
const NOT_OPENED = 'No pudimos abrir la evaluación. Intenta de nuevo.';

export function AssessRoute() {
  const { user, activeInstitutionId } = useSession();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || institutionId === null) return null;
  return <Assess key={institutionId} userId={user.id} institutionId={institutionId} />;
}

function Assess({ userId, institutionId }: { userId: number; institutionId: number }) {
  const db: SyncDatabase = useSQLiteContext();
  const open = useOpenOnce();
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    async (database: SyncDatabase, now: Date) => {
      if (await settleAttempts(database, userId, now)) void requestSync();
      const assessments = await readAssessments(database, { userId, institutionId, now });
      const results = await readResults(database, { userId, institutionId, now });
      return { assessments: withRetakes(assessments, results), results, rejections: await readRejections(database, userId) };
    },
    [userId, institutionId],
  );
  const { state, retry, reload } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus evaluaciones. Intenta de nuevo.' });
  useEffect(() => {
    if (state.status !== 'ready') return;
    const { assessments, at } = state.data;
    const timer = setTimeout(() => void reload(), Math.max(0, nextChange(assessments, at).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [state, reload]);

  const start = async (assessmentId: number) => {
    try {
      const result = await startAttempt(db, { studentId: userId, assessmentId, now: new Date() });
      if ('attemptId' in result) {
        setError(null);
        void requestSync();
        return open(`/attempt/${result.attemptId}` as Href);
      }
      setError(REFUSED[result.refused]);
      await reload();
    } catch (err) {
      setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_OPENED);
    }
  };
  return (
    <AssessScreen
      state={state}
      onRetry={retry}
      onOpen={(id) => void start(id)}
      onOpenResult={(attemptId) => open(`/attempt/${attemptId}` as Href)}
      onStartPlan={(attemptId) => open(`/reinforcement/${attemptId}` as Href)}
      error={error}
    />
  );
}

/** One attempt: its questions until it ends, and then its results. */
export function AttemptRoute() {
  const { user, activeInstitutionId } = useSession();
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || !attemptId || institutionId === null) return null;
  return <Attempt key={attemptId} userId={user.id} institutionId={institutionId} attemptId={attemptId} />;
}

const inProgressOf = (clockRuns: boolean): InProgress => ({
  title: 'Tienes una evaluación en curso',
  text: `Lo que ya respondiste está guardado y puedes seguir después desde Evaluar.${clockRuns ? ' El tiempo no se detiene mientras tanto.' : ''}`,
  stay: 'Seguir en la evaluación',
});
const IN_PROGRESS = { clockRuns: inProgressOf(true), clockStopped: inProgressOf(false) };

type AttemptProps = { userId: number; institutionId: number; attemptId: string };

function Attempt({ userId, institutionId, attemptId }: AttemptProps) {
  const router = useRouter();
  const session = useAttempt(useSQLiteContext(), userId, attemptId);
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student/assess' as Href));
  const { state } = session;
  const attempt = state.phase === 'ready' && state.attempt.canGoOn ? state.attempt : null;
  const clockRuns = attempt !== null && !attempt.clock.pausedAt && (attempt.clock.limits.totalMs !== null || attempt.clock.limits.questionMs !== null);
  useInProgress(attempt && (clockRuns ? IN_PROGRESS.clockRuns : IN_PROGRESS.clockStopped));
  if (state.phase === 'ready' && state.attempt.isFinished && state.attempt.refusal === null) {
    return <Results userId={userId} institutionId={institutionId} attemptId={attemptId} onExit={exit} />;
  }
  return <AttemptScreen session={session} onExit={exit} />;
}

function Results({ userId, institutionId, attemptId, onExit }: AttemptProps & { onExit: () => void }) {
  const read = useCallback(
    async (database: SyncDatabase, now: Date) => {
      const results = await readResults(database, { userId, institutionId, now });
      return { result: results.find((r) => r.attemptId === attemptId) ?? null, rejection: (await readRejections(database, userId)).get(attemptId) };
    },
    [userId, institutionId, attemptId],
  );
  const { state, retry } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus resultados. Intenta de nuevo.' });
  const open = useOpenOnce();
  // The second tap of a double tap on "Terminar" lands here: it must not start the plan.
  const shownAt = useRef(Date.now());
  const startPlan = () => {
    if (Date.now() - shownAt.current >= IGNORE_TAPS_MS) open(`/reinforcement/${attemptId}` as Href);
  };
  return <ResultsScreen state={state} onRetry={retry} onStartPlan={startPlan} onExit={onExit} />;
}

/** The cards of the plan for today, with the review session (9). */
export function ReinforcementRoute() {
  const { user, activeInstitutionId } = useSession();
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const institutionId = user ? institutionForRole(user.memberships, 'student', activeInstitutionId) : null;
  if (!user || !attemptId || institutionId === null) return null;
  return <Reinforcement key={attemptId} userId={user.id} institutionId={institutionId} attemptId={attemptId} />;
}

function Reinforcement({ userId, institutionId, attemptId }: AttemptProps) {
  const db: SyncDatabase = useSQLiteContext();
  const router = useRouter();
  const plan = useMemo(() => {
    const read = async (now: Date) => (await readResults(db, { userId, institutionId, now })).find((r) => r.attemptId === attemptId) ?? null;
    /** Decided once: finishing today's cards does not go on with the ones of tomorrow. */
    let lastDay: number | null = null;
    const load = async (now: Date) => {
      const current = (await read(now))?.plan;
      if (!current) return [];
      lastDay ??= sessionDay(current);
      return current.pending.filter((card) => card.day <= lastDay!).map((card) => card.cardId);
    };
    const startToday = () => {
      lastDay = null;
    };
    return { source: 'reinforcement' as const, load, read, startToday };
  }, [db, userId, institutionId, attemptId]);
  const session = useReviewSession(db, userId, plan);
  // Every answer is already on the phone; leaving sends them without waiting for the next automatic sync.
  useEffect(() => () => void requestSync(), []);
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student/assess' as Href));
  const goOn = () => {
    plan.startToday();
    void session.retry();
  };
  return <ReviewScreen session={session} onExit={exit} end={<PlanEnd read={plan.read} onContinue={goOn} onExit={exit} />} />;
}
