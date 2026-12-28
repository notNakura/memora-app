// Nuevo mazo (19) connected to the session, the local database, the server and Expo Router.
import { useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { API_WAIT_MS, decksApi, withDeadline } from '../../services/api/decks';
import { newRecordId, requestSync } from '../../services/sync';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { type DeckForm, type FormScope, type FormSubject, readFormSubjects, toDeckInput } from './deckForm';
import { DeckFormScreen } from './DeckFormScreen';
import { savedDeckHref } from './savedDeck';
import { useDeckForm } from './useDeckForm';
import { useDeckScope } from './useDeckScope';
import { useLeaveGuard } from './useLeaveGuard';

const NO_SUBJECTS = {
  student: 'Los mazos son de una materia. Únete a una sección con el código que te dieron y vuelve a intentarlo.',
  teacher: 'Los mazos son de una materia. Cuando tengas una sección a tu cargo podrás crear mazos de su materia.',
};

export function NewDeckRoute() {
  const scope = useDeckScope();
  return scope ? <NewDeck key={scope.institutionId} {...scope} /> : null;
}

function useGoBack(role: FormScope['role']) {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(`/${role}/decks` as Href));
}

function NewDeck(scope: FormScope) {
  const db = useSQLiteContext();
  const goBack = useGoBack(scope.role);
  const { state, reload } = useLoad(() => readFormSubjects(db, scope));
  if (state.status === 'ready' && state.data.length > 0) return <Form scope={scope} subjects={state.data} />;
  return (
    <TeacherFrame title="Nuevo mazo" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => <EmptyState title="Aún no tienes materias" message={NO_SUBJECTS[scope.role]} />}
      </LoadGate>
    </TeacherFrame>
  );
}

function Form({ scope, subjects }: { scope: FormScope; subjects: FormSubject[] }) {
  const { institutionId, role } = scope;
  const router = useRouter();
  const goBack = useGoBack(role);
  const { withAccess } = useSession();
  /** The same one on every retry, so a lost answer does not create the deck twice. */
  const [clientId] = useState(newRecordId);
  const [initial] = useState<DeckForm>({
    name: '',
    subjectId: subjects.length === 1 ? subjects[0].subjectId : null,
    visibility: 'private',
    cards: [],
  });
  const deck = useDeckForm(initial, subjects, async (form) => {
    await withDeadline(withAccess((token) => decksApi.create(token, institutionId, { ...toDeckInput(form), clientId })));
    // Brings the deck with the ids the server gave it, to show it in Míos; if it takes long, it arrives later.
    await withDeadline(requestSync(), API_WAIT_MS).catch(() => undefined);
  });
  const { asking, stay, leave } = useLeaveGuard(deck.dirty);
  const publish = async () => {
    if (await deck.submit()) leave(() => router.dismissTo(savedDeckHref(role, 'published')));
  };
  return (
    <>
      <DeckFormScreen role={role} subjects={subjects} deck={deck} onBack={goBack} onPublish={() => void publish()} />
      <Sheet visible={asking} title="No has publicado este mazo" onClose={stay}>
        <Text style={typography.body}>Si sales ahora, se pierde lo que escribiste.</Text>
        <Button3D label="Seguir escribiendo" onPress={stay} />
        <Button3D label="Salir sin guardar" size="secondary" tone="dark" onPress={() => leave()} />
      </Sheet>
    </>
  );
}
