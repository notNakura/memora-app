// Nuevo mazo and Editar mazo (19) connected to the session, the local database, the server and Expo Router.
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { ApiError } from '../../services/api/client';
import { decksApi, withDeadline } from '../../services/api/decks';
import { lastSyncOutcome, newRecordId, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import {
  deckChanges, type DeckForm, type FormScope, type FormSubject, type OwnDeck, readFormSubjects, readOwnDeck, rebase, toDeckInput,
} from './deckForm';
import { DeckFormScreen } from './DeckFormScreen';
import { savedDeckHref } from './savedDeck';
import { useDeckForm } from './useDeckForm';
import { useDeckScope } from './useDeckScope';
import { useLeaveGuard } from './useLeaveGuard';

export const EDIT_TEXTS = {
  offline: 'Para editar un mazo necesitas conexión a internet.',
  notSaved: 'No hay conexión: tus cambios siguen aquí, pero no se han guardado. Toca «Guardar cambios» cuando vuelva.',
  gone: 'No encontramos ese mazo entre los tuyos.',
};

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

/** Brings what the server just saved, to show it at once; if it takes long, it arrives later. */
export const syncBriefly = () => withDeadline(requestSync()).catch(() => undefined);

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
    await syncBriefly();
  });
  return (
    <GuardedForm
      role={role}
      mode="new"
      subjects={subjects}
      deck={deck}
      lost="Si sales ahora, se pierde lo que escribiste."
      onSaved={() => router.dismissTo(savedDeckHref(role, 'published'))}
    />
  );
}

type GuardedProps = Pick<Parameters<typeof DeckFormScreen>[0], 'role' | 'mode' | 'subjects' | 'deck'> & { lost: string; onSaved: () => void };

/** The form, which asks before leaving with changes that are not saved. */
function GuardedForm({ lost, onSaved, ...form }: GuardedProps) {
  const goBack = useGoBack(form.role);
  const { asking, stay, leave } = useLeaveGuard(form.deck.dirty);
  const submit = async () => {
    if (await form.deck.submit()) leave(onSaved);
  };
  return (
    <>
      <DeckFormScreen {...form} onBack={goBack} onSubmit={() => void submit()} />
      <Sheet visible={asking} title={form.mode === 'new' ? 'No has publicado este mazo' : 'No has guardado los cambios'} onClose={stay}>
        <Text style={typography.body}>{lost}</Text>
        <Button3D label="Seguir escribiendo" onPress={stay} />
        <Button3D label="Salir sin guardar" size="secondary" tone="dark" onPress={() => leave()} />
      </Sheet>
    </>
  );
}

/** Editar mazo (CU-22): it starts from what the server has now, so it needs a connection. */
export function EditDeckRoute() {
  const scope = useDeckScope();
  const raw = useLocalSearchParams<{ deckId: string }>().deckId;
  if (!scope || !/^[1-9]\d{0,9}$/.test(raw ?? '')) return null;
  return <EditDeck key={`${scope.institutionId}:${raw}`} scope={scope} deckId={Number(raw)} />;
}

async function readFreshDeck(db: SyncDatabase, scope: FormScope, deckId: number, offline: string): Promise<OwnDeck> {
  await withDeadline(requestSync());
  const outcome = lastSyncOutcome(db);
  if (!outcome || outcome.error) {
    throw outcome?.offline === false ? new ApiError(500, 'SYNC', outcome.error as string) : new ApiError(0, 'NETWORK', offline);
  }
  const deck = await readOwnDeck(db, scope, deckId);
  if (!deck) throw new ApiError(404, 'DECK_NOT_FOUND', EDIT_TEXTS.gone);
  return deck;
}

type EditProps = { scope: FormScope; deckId: number };

function EditDeck({ scope, deckId }: EditProps) {
  const db = useSQLiteContext();
  const goBack = useGoBack(scope.role);
  const { state, reload } = useLoad(() => readFreshDeck(db, scope, deckId, EDIT_TEXTS.offline));
  if (state.status === 'ready') return <EditForm scope={scope} deckId={deckId} own={state.data} />;
  return (
    <TeacherFrame title="Editar mazo" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => null}
      </LoadGate>
    </TeacherFrame>
  );
}

function EditForm({ scope, deckId, own }: EditProps & { own: OwnDeck }) {
  const db = useSQLiteContext();
  const goBack = useGoBack(scope.role);
  const { withAccess } = useSession();
  /** The answer of a previous try was lost: the server may already have the changes. */
  const uncertain = useRef(false);

  const save = async (form: DeckForm) => {
    const edit = uncertain.current
      ? rebase(own.form, form, (await readFreshDeck(db, scope, deckId, EDIT_TEXTS.notSaved)).form)
      : { base: own.form, form };
    const changes = deckChanges(edit.base, edit.form);
    if (!changes) return;
    try {
      await withDeadline(withAccess((token) => decksApi.update(token, scope.institutionId, deckId, changes.patch)));
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) uncertain.current = true;
      if (!(err instanceof ApiError)) throw err;
      // The request only has the cards that changed: each error goes back to the place of its card in the form.
      const fields = Object.entries(err.fields).map(([field, message]) => [
        field.replace(/^cards\.(\d+)/, (_, i) => `cards.${edit.form.cards.indexOf(changes.sent[Number(i)])}`),
        message,
      ]);
      throw new ApiError(err.status, err.code, err.code === 'NETWORK' ? EDIT_TEXTS.notSaved : err.message, Object.fromEntries(fields));
    }
    await syncBriefly();
  };
  const deck = useDeckForm(own.form, [own.subject], save);
  return (
    <GuardedForm role={scope.role} mode="edit" subjects={[own.subject]} deck={deck} lost="Si sales ahora, se pierden los cambios." onSaved={goBack} />
  );
}
