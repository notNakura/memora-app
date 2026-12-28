// Evaluación diagnóstica (8) connected to the session, the local database and Expo Router.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { useLeaveGuard } from '../decks/useLeaveGuard';
import { useInProgress } from '../shell/inProgress';
import { DiagnosticScreen } from './DiagnosticScreen';
import { useDiagnostic } from './useDiagnostic';

export function DiagnosticRoute() {
  const { user } = useSession();
  const { deckId } = useLocalSearchParams<{ deckId: string }>();
  if (!user || !/^[1-9]\d{0,9}$/.test(deckId ?? '')) return null;
  return <Diagnostic key={`${user.id}:${deckId}`} userId={user.id} deckId={Number(deckId)} />;
}

const LEAVE = 'Lo que ya respondiste se guarda y el resto del mazo empieza como nuevo. Estas preguntas se presentan una sola vez.';
const IN_PROGRESS = { title: 'Estás respondiendo qué ya sabes de un mazo', text: `Si sales, terminas aquí. ${LEAVE}`, stay: 'Seguir respondiendo' };

function Diagnostic({ userId, deckId }: { userId: number; deckId: number }) {
  const router = useRouter();
  const session = useDiagnostic(useSQLiteContext(), userId, deckId);
  const view = session.state.phase === 'question' ? session.state.view : null;
  /** A reminder already asked about this question: leaving with it does not ask again. */
  const [askedIn, setAskedIn] = useState<number | null>(null);
  const questionId = view?.question?.questionId ?? null;
  useInProgress(useMemo(() => (questionId === null ? null : { ...IN_PROGRESS, onAsk: () => setAskedIn(questionId) }), [questionId]));
  const { asking, stay, leave } = useLeaveGuard(questionId !== null && questionId !== askedIn);
  // Ended before leaving, so what comes next already counts it. If it fails, the next sync ends it.
  const endAndLeave = () => void session.end().catch(() => undefined).then(() => leave());
  return (
    <>
      <DiagnosticScreen session={session} onExit={() => (router.canGoBack() ? router.back() : router.replace('/student'))} />
      <Sheet visible={asking} title="¿Terminar aquí?" onClose={stay}>
        <Text style={typography.body}>{LEAVE}</Text>
        <Button3D label="Seguir respondiendo" onPress={stay} />
        <Button3D label="Terminar aquí" size="secondary" tone="dark" onPress={endAndLeave} />
      </Sheet>
    </>
  );
}
