// Evaluar (12), Antes de empezar (12b), Presentar evaluación (13), Resultados (14) and its reinforcement plan connected to the session, the local database and Expo Router.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '../../services/api/client';
import { ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { readRejections } from '../../services/sync/refusedAttempts';
import { useOpenedStudentInstitution } from '../auth/keptScope';
import { useSession } from '../auth/session';
import { useCheckRequests } from '../onboarding/useCheckRequests';
import { institutionForRole } from '../auth/startRoute';
import { useOpenOnce } from '../decks/routes';
import { isInSection } from '../sections/inSection';
import { ReviewScreen } from '../review/ReviewScreen';
import { useReviewSession } from '../review/useReviewSession';
import { useInProgress } from '../shell/inProgress';
import { useInstitutionData } from '../shell/useInstitutionData';
import type { AssessmentSummary } from './assessmentList';
import { AssessScreen } from './AssessScreen';
import { resumeAttempt, startAttempt } from './attempts';
import { readResults } from './attemptResults';
import { AttemptScreen } from './AttemptScreen';
import { readAssessData, useReadOnChange } from './pendingWork';
import { ResultsScreen } from './ResultsScreen';
import { StartScreen } from './StartScreen';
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
  if (!user) return null;
  return <Assess key={institutionId} user={user} institutionId={institutionId} />;
}

function Assess({ user, institutionId }: { user: User; institutionId: number | null }) {
  const checkRequests = useCheckRequests();
  const userId = user.id;
  const open = useOpenOnce();
  const { goTo, error } = useOpenAssessment(userId);
  const read = useCallback(
    async (database: SyncDatabase, now: Date) => ({
      ...(institutionId === null ? { assessments: [], results: [] } : await readAssessData(database, { userId, institutionId, now })),
      inSection: await isInSection(database, userId),
      rejections: await readRejections(database, userId),
    }),
    [userId, institutionId],
  );
  const { state, retry, reload } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus evaluaciones. Intenta de nuevo.' });
  useReadOnChange(state, reload);
  return (
    <AssessScreen
      user={user}
      onJoinSection={() => open('/join-section' as Href)}
      onCheckRequests={checkRequests}
      state={state}
      onRetry={retry}
      onOpen={(assessment) => void goTo(assessment)}
      onOpenResult={(attemptId) => open(`/attempt/${attemptId}` as Href)}
      onStartPlan={(attemptId) => open(`/reinforcement/${attemptId}` as Href)}
      error={error}
    />
  );
}

/** Opens the rules of an assessment or, with one touch, the question where it was left: its clock goes on. */
export function useOpenAssessment(userId: number) {
  const db: SyncDatabase = useSQLiteContext();
  const open = useOpenOnce();
  const [error, setError] = useState<string | null>(null);
  const goTo = async ({ phase, assessmentId, attemptId }: AssessmentSummary) => {
    if (phase === 'open' || attemptId === null) return open(`/assessment/${assessmentId}` as Href);
    try {
      await resumeAttempt(db, { studentId: userId, attemptId, now: new Date() });
      setError(null);
      open(`/attempt/${attemptId}` as Href);
    } catch (err) {
      setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_OPENED);
    }
  };
  return { goTo, error };
}

/** Antes de empezar (12b). */
export function StartRoute() {
  const { user } = useSession();
  const { assessmentId } = useLocalSearchParams<{ assessmentId: string }>();
  const institutionId = useOpenedStudentInstitution();
  if (!user || !assessmentId || institutionId === null) return null;
  return <Start key={assessmentId} userId={user.id} institutionId={institutionId} assessmentId={Number(assessmentId)} />;
}

function Start({ userId, institutionId, assessmentId }: { userId: number; institutionId: number; assessmentId: number }) {
  const db: SyncDatabase = useSQLiteContext();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    async (database: SyncDatabase, now: Date) => {
      const { assessments } = await readAssessData(database, { userId, institutionId, now });
      return { assessments, assessment: assessments.find((a) => a.assessmentId === assessmentId) ?? null };
    },
    [userId, institutionId, assessmentId],
  );
  const { state, retry, reload } = useInstitutionData({ userId, institutionId, read, notRead: NOT_OPENED });
  useReadOnChange(state, reload);
  // The second tap of a double tap on "Empezar" lands here: it must not start the clock.
  const shownAt = useRef(Date.now());
  const starting = useRef(false);
  const start = async () => {
    if (starting.current || Date.now() - shownAt.current < IGNORE_TAPS_MS) return;
    starting.current = true;
    try {
      const result = await startAttempt(db, { studentId: userId, assessmentId, now: new Date() });
      if ('attemptId' in result) {
        void requestSync();
        // It takes the place of this screen: leaving the assessment goes back to where it was opened from.
        return router.replace(`/attempt/${result.attemptId}` as Href);
      }
      setError(REFUSED[result.refused]);
      await reload();
    } catch (err) {
      setError(err instanceof ReadOnlyInstitutionError ? err.message : NOT_OPENED);
    }
    starting.current = false;
  };
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student/assess' as Href));
  return <StartScreen state={state} onRetry={retry} onStart={() => void start()} onExit={exit} error={error} />;
}

/** One attempt: its questions until it ends, and then its results. */
export function AttemptRoute() {
  const { user } = useSession();
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const institutionId = useOpenedStudentInstitution();
  if (!user || !attemptId || institutionId === null) return null;
  return <Attempt key={attemptId} userId={user.id} institutionId={institutionId} attemptId={attemptId} />;
}

const IN_PROGRESS = {
  title: 'Tienes una evaluación en curso',
  text: 'Queda en pausa y lo que ya respondiste está guardado. Puedes seguir después desde Hoy o Evaluar.',
  stay: 'Seguir en la evaluación',
};

type AttemptProps = { userId: number; institutionId: number; attemptId: string };

function Attempt({ userId, institutionId, attemptId }: AttemptProps) {
  const router = useRouter();
  const session = useAttempt(useSQLiteContext(), userId, attemptId);
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student/assess' as Href));
  const { state } = session;
  const attempt = state.phase === 'ready' && state.attempt.canGoOn ? state.attempt : null;
  const { pause } = session;
  // Its time must not run while the person is asked whether to leave.
  const inProgress = useMemo(() => ({ ...IN_PROGRESS, onAsk: () => void pause() }), [pause]);
  useInProgress(attempt && inProgress);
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
  const { user } = useSession();
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const institutionId = useOpenedStudentInstitution();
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
    const load = async (now: Date, done: number) => {
      // The cards of a session are the ones it started with, so its count does not grow: PlanEnd offers any other.
      if (done > 0) return [];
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
    void session.startOver();
  };
  return <ReviewScreen session={session} onExit={exit} end={<PlanEnd read={plan.read} onContinue={goOn} onExit={exit} />} />;
}
