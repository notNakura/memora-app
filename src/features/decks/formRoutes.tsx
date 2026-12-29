// Nuevo mazo and Editar mazo (19) connected to the session, the local database, the server and Expo Router.
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { ApiError } from '../../services/api/client';
import { decksApi, withDeadline } from '../../services/api/decks';
import { forgetUploads, holdPhotos, uploadExpired, uploadPhotos } from '../../services/cardImages/photos';
import {
  deleteDraft, deleteEdit, type Draft, holdDraft, lastSyncOutcome, newRecordId, readDraft, readEdit, releaseDraft, requestSync, saveDraft,
  saveEdit,
} from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { useSession } from '../auth/session';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import {
  deckChanges, type DeckForm, type FormCard, type FormScope, type FormSubject, fromDraft, type OwnDeck, readFormSubjects, readOwnDeck, rebase, recoverEdit,
  type SavedEdit, toDraft,
} from './deckForm';
import { DeckFormScreen } from './DeckFormScreen';
import { type SavedDeck, savedDeckHref } from './savedDeck';
import { useDeckForm } from './useDeckForm';
import { useDeckScope } from './useDeckScope';
import { useLeaveGuard } from './useLeaveGuard';
import { useSafetyCopy } from './useSafetyCopy';

export const DRAFT_TEXTS = {
  gone: 'Ese borrador ya no está en este teléfono. Si ya se guardó, lo verás en Mis mazos.',
  sent: 'Este mazo ya se envió. Podrás corregirlo cuando sepamos si llegó.',
};
export const EDIT_TEXTS = {
  offline: 'Para editar un mazo necesitas conexión a internet.',
  notSaved: 'No hay conexión: tus cambios siguen aquí, pero no se han guardado. Toca «Guardar cambios» cuando vuelva.',
  gone: 'No encontramos ese mazo entre los tuyos.',
  cardsGone: 'Una tarjeta que corregiste se quitó del mazo desde otro teléfono. Quítala también aquí y guarda los demás cambios.',
  cardGone: 'Esta tarjeta se quitó del mazo desde otro teléfono.',
};

const NO_SUBJECTS = {
  student:
    'Los mazos son de una materia, y las materias llegan con tu sección. Únete a la tuya con el código que te dieron. Si ya lo enviaste, espera a que te aprueben.',
  teacher: 'Los mazos son de una materia. Cuando tengas una sección a tu cargo podrás crear mazos de su materia.',
};

/** With `draft`, it opens a deck of the phone that is not published yet. */
export function NewDeckRoute() {
  const scope = useDeckScope();
  const { draft } = useLocalSearchParams<{ draft?: string }>();
  return scope ? <NewDeck key={`${scope.institutionId}:${draft}`} scope={scope} opened={draft} /> : null;
}

function useGoBack(role: FormScope['role']) {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(`/${role}/decks` as Href));
}

/** Brings what the server just saved, to show it at once; if it takes long, it arrives later. */
export const syncBriefly = () => withDeadline(requestSync()).catch(() => undefined);

type Opened = { subjects: FormSubject[]; draft: Draft | null };

function NewDeck({ scope, opened }: { scope: FormScope; opened?: string }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const goBack = useGoBack(scope.role);
  const [draftId] = useState(() => opened ?? newRecordId());
  // Before reading it: the sync must not publish it while it is being written.
  useEffect(() => {
    holdDraft(draftId, 'writing');
    return () => {
      if (releaseDraft(draftId)) void requestSync();
    };
  }, [draftId]);
  const { state, reload } = useLoad(async (): Promise<Opened> => {
    const subjects = await readFormSubjects(db, scope);
    if (!opened) return { subjects, draft: null };
    const draft = await readDraft(db, scope, opened);
    if (!draft) throw new ApiError(404, 'DRAFT_NOT_FOUND', DRAFT_TEXTS.gone);
    if (draft.sent) throw new ApiError(409, 'DRAFT_SENT', DRAFT_TEXTS.sent);
    return { subjects, draft };
  });
  if (state.status === 'ready' && (state.data.draft || state.data.subjects.length > 0)) {
    return <Form scope={scope} draftId={draftId} {...state.data} />;
  }
  return (
    <TeacherFrame title="Nuevo mazo" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => (
          <>
            <EmptyState title="Aún no tienes materias" message={NO_SUBJECTS[scope.role]} />
            {scope.role === 'student' ? (
              <Button3D label="Unirme a una sección" onPress={() => router.push('/join-section' as Href)} />
            ) : null}
          </>
        )}
      </LoadGate>
    </TeacherFrame>
  );
}

const rejection = ({ rejected }: Draft) => rejected && new ApiError(400, 'REJECTED', rejected.reason, rejected.fields);

function Form({ scope, draftId, subjects, draft }: Opened & { scope: FormScope; draftId: string }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const [initial] = useState<DeckForm>(() =>
    draft
      ? fromDraft(draft.deck, subjects)
      : { name: '', subjectId: subjects.length === 1 ? subjects[0].subjectId : null, visibility: 'private', cards: [] },
  );
  const finish = (saved: SavedDeck) => router.dismissTo(savedDeckHref(scope.role, saved));
  const result = useRef<SavedDeck>('published');
  const write = (form: DeckForm, publish: boolean) => saveDraft(db, scope, draftId, { deck: toDraft(form), publish, newId: newRecordId });
  /** The draft (null: there was none) the safety copy replaced; undefined while the person's own version is the one saved. */
  const replaced = useRef<Draft | null>(undefined);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const copy = useSafetyCopy({
    unsaved: () => deck.unsaved(),
    write: async (form) => {
      const before = replaced.current === undefined ? await readDraft(db, scope, draftId) : replaced.current;
      await write(form, false);
      replaced.current = before;
    },
    undo: async () => {
      const before = replaced.current;
      if (before === null) await deleteDraft(db, scope.userId, draftId);
      else if (before) await saveDraft(db, scope, draftId, { ...before, newId: newRecordId });
      replaced.current = undefined;
      // Closing the form publishes it, but it closed before it was back in the queue.
      if (before?.publish && closed.current) void requestSync();
    },
  });
  const keep = (form: DeckForm, publish: boolean) =>
    copy.replace(async () => {
      await write(form, publish);
      replaced.current = undefined;
    });

  // Saved on the phone first: neither closing the app nor a lost answer loses it or publishes it twice.
  const publish = async (form: DeckForm) => {
    await keep(form, true);
    holdDraft(draftId, 'publishing');
    await syncBriefly();
    const left = await readDraft(db, scope, draftId);
    const rejected = left && rejection(left);
    if (rejected) holdDraft(draftId, 'writing');
    if (form.visibility === 'private') result.current = left ? 'queuedPrivate' : 'private';
    else result.current = left ? 'queued' : 'published';
    return rejected;
  };
  const deck = useDeckForm(initial, subjects, publish, { rejected: draft && rejection(draft) });
  const keepDraft = () =>
    deck.store(async (form) => {
      await keep(form, false);
      return null;
    });
  return (
    <GuardedForm
      role={scope.role}
      mode="new"
      subjects={subjects}
      deck={deck}
      lost="Puedes guardarlo como borrador en este teléfono y seguir después. Si sales sin guardar, se pierde lo que escribiste."
      onSaved={() => finish(result.current)}
      copy={copy}
      onKeep={async () => (await keepDraft()) && (() => finish('draft'))}
    />
  );
}

type GuardedProps = Pick<Parameters<typeof DeckFormScreen>[0], 'role' | 'mode' | 'subjects' | 'deck' | 'openCard'> & {
  lost: string;
  onSaved: () => void;
  copy: ReturnType<typeof useSafetyCopy>;
  /** Saves it as a draft; resolves to how to leave, or false when it could not. */
  onKeep?: () => Promise<false | (() => void)>;
};

/** The form, which asks before leaving with changes that are not saved. */
function GuardedForm({ lost, onSaved, copy, onKeep, ...form }: GuardedProps) {
  const goBack = useGoBack(form.role);
  useEffect(() => holdPhotos(), []);
  const { asking, stay, leave } = useLeaveGuard(form.deck.dirty);
  const submit = async () => {
    if (await form.deck.submit()) leave(onSaved);
  };
  const keep = async (save: NonNullable<typeof onKeep>) => {
    stay();
    const go = await save();
    if (go) leave(go);
  };
  const giveUp = async () => {
    // What is being saved goes on, and nobody waits for it.
    if (!form.deck.busy) await copy.discard().catch(() => undefined);
    leave();
  };
  return (
    <>
      <DeckFormScreen {...form} onBack={goBack} onSubmit={() => void submit()} onCardClosed={copy.refresh} onPickFile={copy.keep} />
      <Sheet visible={asking} title={form.mode === 'new' ? `No has ${form.deck.form.visibility === 'private' ? 'guardado' : 'publicado'} este mazo` : 'No has guardado los cambios'} onClose={stay}>
        <Text style={typography.body}>{lost}</Text>
        {onKeep ? <Button3D label="Guardar borrador" onPress={() => void keep(onKeep)} /> : null}
        <Button3D label="Seguir escribiendo" size={onKeep ? 'secondary' : 'primary'} tone={onKeep ? 'dark' : undefined} onPress={stay} />
        <Button3D label="Salir sin guardar" size="secondary" tone="dark" onPress={() => void giveUp()} />
      </Sheet>
    </>
  );
}

/** Editar mazo (CU-22): it starts from what the server has now, so it needs a connection. `card` opens that card at once. */
export function EditDeckRoute() {
  const scope = useDeckScope();
  const { deckId: raw, card } = useLocalSearchParams<{ deckId: string; card?: string }>();
  if (!scope || !/^[1-9]\d{0,9}$/.test(raw ?? '')) return null;
  return <EditDeck key={`${scope.institutionId}:${raw}`} scope={scope} deckId={Number(raw)} cardId={Number(card)} />;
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

type EditProps = { scope: FormScope; deckId: number; cardId: number };

function EditDeck({ scope, deckId, cardId }: EditProps) {
  const db = useSQLiteContext();
  const goBack = useGoBack(scope.role);
  const { state, reload } = useLoad(async () => {
    const own = await readFreshDeck(db, scope, deckId, EDIT_TEXTS.offline);
    const edit = await readEdit<SavedEdit>(db, scope, deckId);
    const recovered = edit && recoverEdit(edit, own.form);
    if (edit && !recovered) await deleteEdit(db, scope, deckId); // The server already has them.
    return { own, recovered };
  });
  if (state.status === 'ready') return <EditForm scope={scope} deckId={deckId} cardId={cardId} {...state.data} />;
  return (
    <TeacherFrame title="Editar mazo" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => null}
      </LoadGate>
    </TeacherFrame>
  );
}

/** The deck changed on another phone since it was opened. */
const isOutdated = (err: unknown) =>
  err instanceof ApiError && err.status === 400 && Object.keys(err.fields).some((field) => /^(cards\.\d+\.cardId|deletedCardIds)$/.test(field));

function EditForm({ scope, deckId, cardId, own, recovered }: EditProps & { own: OwnDeck; recovered: DeckForm | null }) {
  const db = useSQLiteContext();
  const goBack = useGoBack(scope.role);
  const { withAccess } = useSession();
  /** The deck of the server; null when it may have changed: the answer of a try was lost, or it was edited elsewhere. */
  const current = useRef<DeckForm | null>(own.form);

  const write = (form: DeckForm) => saveEdit(db, scope, deckId, { base: own.form, form } satisfies SavedEdit);
  const copy = useSafetyCopy({
    unsaved: () => deck.unsaved(),
    write,
    undo: async () => {
      await deleteEdit(db, scope, deckId);
    },
  });

  const send = async (form: DeckForm) => {
    current.current ??= (await readFreshDeck(db, scope, deckId, EDIT_TEXTS.notSaved)).form;
    const edit = rebase(own.form, form, current.current);
    /** Errors go to the place of each card in the form. */
    const placeOf = (card: FormCard) => `cards.${form.cards.findIndex((c) => c.key === card.key)}`;
    if (edit.gone.length > 0) {
      throw new ApiError(409, 'CARDS_GONE', EDIT_TEXTS.cardsGone, Object.fromEntries(edit.gone.map((c) => [`${placeOf(c)}.cardId`, EDIT_TEXTS.cardGone])));
    }
    const changes = deckChanges(edit.base, edit.form);
    if (!changes) return;
    try {
      await withDeadline(withAccess((token) => decksApi.update(token, scope.institutionId, deckId, changes.patch)));
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500 || isOutdated(err)) current.current = null;
      if (!(err instanceof ApiError)) throw err;
      // The request only has the cards that changed.
      const fields = Object.entries(err.fields).map(([field, message]) => [
        field.replace(/^cards\.(\d+)/, (_, i) => placeOf(changes.sent[Number(i)])),
        message,
      ]);
      throw new ApiError(err.status, err.code, err.code === 'NETWORK' ? EDIT_TEXTS.notSaved : err.message, Object.fromEntries(fields));
    }
  };
  const save = async (form: DeckForm) => {
    // The phone may close the app before the answer. Without this copy it can be saved just the same.
    await copy.replace(() => write(form).catch(() => undefined));
    let ready = form;
    const attempt = async () => {
      const cards = await uploadPhotos(withAccess, scope, ready.cards);
      if (cards !== ready.cards) {
        ready = { ...ready, cards };
        // If the answer is lost, the images tell which of these cards did arrive.
        await write(ready).catch(() => undefined);
      }
      await send(ready);
    };
    await attempt().catch((err) => {
      if (uploadExpired(err, ready.cards)) ready = { ...ready, cards: forgetUploads(ready.cards) };
      else if (!isOutdated(err)) throw err;
      return attempt(); // Over the deck as it is now.
    });
    await deleteEdit(db, scope, deckId).catch(() => undefined);
    await syncBriefly();
    return null;
  };
  const deck = useDeckForm(own.form, [own.subject], save, { published: own.form, recovered });
  return (
    <GuardedForm
      role={scope.role}
      mode="edit"
      subjects={[own.subject]}
      deck={deck}
      openCard={cardId}
      lost="Si sales ahora, se pierden los cambios."
      onSaved={goBack}
      copy={copy}
    />
  );
}
