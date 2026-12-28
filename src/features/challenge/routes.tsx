// Reto de dominio (11) connected to the session, the local database and Expo Router.
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo } from 'react';
import { useSession } from '../auth/session';
import { useInProgress } from '../shell/inProgress';
import { ChallengeScreen } from './ChallengeScreen';
import { useChallenge } from './useChallenge';

export function ChallengeRoute() {
  const { user } = useSession();
  return user ? <Challenge key={user.id} userId={user.id} /> : null;
}

const IN_PROGRESS = {
  title: 'Tienes un reto en curso',
  text: 'Queda en pausa y lo que ya respondiste está guardado. Puedes seguir desde Hoy durante las próximas 24 horas.',
  stay: 'Seguir en el reto',
};

function Challenge({ userId }: { userId: number }) {
  const router = useRouter();
  const session = useChallenge(useSQLiteContext(), userId);
  const { pause } = session;
  // Its seconds must not run under the question.
  const inProgress = useMemo(() => ({ ...IN_PROGRESS, onAsk: () => void pause() }), [pause]);
  useInProgress(session.state.phase === 'question' ? inProgress : null);
  return <ChallengeScreen session={session} onExit={() => (router.canGoBack() ? router.back() : router.replace('/student'))} />;
}
