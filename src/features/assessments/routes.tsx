// Evaluar (12), Presentar evaluación (13) and Resultados (14) connected to the session, the local database and Expo Router.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ReadOnlyInstitutionError, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { useSession } from '../auth/session';
import { institutionForRole } from '../auth/startRoute';
import { useOpenOnce } from '../decks/routes';
import { useInstitutionData } from '../shell/useInstitutionData';
import { readAssessments } from './assessmentList';
import { AssessScreen } from './AssessScreen';
import { settleAttempts, startAttempt } from './attempts';
import { readResults } from './attemptResults';
import { AttemptScreen } from './AttemptScreen';
import { ResultsScreen } from './ResultsScreen';
import { useAttempt } from './useAttempt';

const REFUSED = {
  upcoming: 'Esta evaluación todavía no abre.',
  closed: 'Esta evaluación ya cerró.',
  unavailable: 'Esta evaluación ya no está disponible.',
};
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
      return {
        assessments: await readAssessments(database, { userId, institutionId, now }),
        results: await readResults(database, { userId, institutionId }),
      };
    },
    [userId, institutionId],
  );
  const { state, retry, reload } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus evaluaciones. Intenta de nuevo.' });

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

type AttemptProps = { userId: number; institutionId: number; attemptId: string };

function Attempt({ userId, institutionId, attemptId }: AttemptProps) {
  const router = useRouter();
  const session = useAttempt(useSQLiteContext(), userId, attemptId);
  const exit = () => (router.canGoBack() ? router.back() : router.replace('/student/assess' as Href));
  const { state } = session;
  if (state.phase === 'ready' && state.attempt.isFinished && state.attempt.refusal === null) {
    return <Results userId={userId} institutionId={institutionId} attemptId={attemptId} onExit={exit} />;
  }
  return <AttemptScreen session={session} onExit={exit} />;
}

function Results({ userId, institutionId, attemptId, onExit }: AttemptProps & { onExit: () => void }) {
  const read = useCallback(
    async (database: SyncDatabase) => {
      const results = await readResults(database, { userId, institutionId });
      return { result: results.find((r) => r.attemptId === attemptId) ?? null };
    },
    [userId, institutionId, attemptId],
  );
  const { state, retry } = useInstitutionData({ userId, institutionId, read, notRead: 'No pudimos leer tus resultados. Intenta de nuevo.' });
  return <ResultsScreen state={state} onRetry={retry} onExit={onExit} />;
}
