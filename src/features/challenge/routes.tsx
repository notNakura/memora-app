// Reto de dominio (11) connected to the session, the local database and Expo Router.
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useSession } from '../auth/session';
import { ChallengeScreen } from './ChallengeScreen';
import { useChallenge } from './useChallenge';

export function ChallengeRoute() {
  const { user } = useSession();
  return user ? <Challenge key={user.id} userId={user.id} /> : null;
}

function Challenge({ userId }: { userId: number }) {
  const router = useRouter();
  const session = useChallenge(useSQLiteContext(), userId);
  return <ChallengeScreen session={session} onExit={() => (router.canGoBack() ? router.back() : router.replace('/student'))} />;
}
