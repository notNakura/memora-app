// State of Nuevo mazo (19).
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { ReadOnlyInstitutionError } from '../../services/sync';
import { errorMessage } from '../teacher/texts';
import { checkDeck, countThatFit, type DeckErrors, type DeckForm, type FormCard, type FormSubject, splitErrors, unfinishedCards, withCard } from './deckForm';

export const RECOVERED = 'Recuperamos los cambios que no llegaste a guardar.';
export const UNITS_REMOVED = 'Las unidades eran de la otra materia: tus tarjetas quedaron sin unidad.';
export const UNITS_LEFT_OUT = 'Un mazo propio no tiene unidades: tus tarjetas quedaron sin unidad.';

type Message = { tone: 'info' | 'error'; text: string };

/** Rejects when nothing was saved. Resolves to an error when it is saved on the phone but the server did not accept it. */
type Save = (form: DeckForm) => Promise<ApiError | null>;

const problemOf = (err: unknown, cards: FormCard[]) => {
  const { deck, cards: cardErrors } = splitErrors(err instanceof ApiError ? err.fields : {}, cards);
  const { name, subjectId, ...others } = deck;
  const reason = err instanceof ReadOnlyInstitutionError ? err.message : errorMessage(err);
  const message: Message = { tone: 'error', text: [reason, ...Object.values(others)].join(' ') };
  return { errors: { name, subjectId }, cardErrors, message };
};

type Options = {
  /** Why the server did not accept the deck as it opens. */
  rejected?: ApiError | null;
  /** The deck the server has, when it is being edited. */
  published?: DeckForm;
  /** Changes to `published` that were not saved, to go on with them. */
  recovered?: DeckForm | null;
};

export function useDeckForm(opened: DeckForm, subjects: FormSubject[], save: Save, { rejected, published, recovered }: Options = {}) {
  const initial = recovered ?? opened;
  const [start] = useState(() => {
    const problem = rejected && problemOf(rejected, initial.cards);
    const message: Message | null = recovered ? { tone: 'info', text: RECOVERED } : null;
    return { errors: {}, message, ...problem, cardErrors: { ...unfinishedCards(initial.cards, published?.cards), ...problem?.cardErrors } };
  });
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(opened);
  const [errors, setErrors] = useState<DeckErrors>(start.errors);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>(start.cardErrors);
  const [message, setMessage] = useState<Message | null>(start.message);
  const [busy, setBusy] = useState(false);
  /**
   * Changes at once, unlike the state: a double tap must not save the deck twice. Nothing changes meanwhile either: the
   * form closes when it is saved, and what was written after sending it would be lost.
   */
  const saving = useRef(false);
  const latest = useRef({ form, saved });
  latest.current = { form, saved };
  /** The card open in the editor, half written; null when it has nothing new. */
  const writing = useRef<FormCard | null>(null);

  /** What would be lost if the app closed now, or null; undefined while it is being saved: it is already on the phone. */
  const unsaved = (): DeckForm | null | undefined => {
    const { form: now, saved: before } = latest.current;
    if (saving.current) return undefined;
    if (writing.current) return { ...now, cards: withCard(now.cards, writing.current) };
    return now === before ? null : now;
  };

  const change = useCallback((patch: Partial<DeckForm>, field?: keyof DeckErrors) => {
    if (saving.current) return;
    setForm((f) => ({ ...f, ...patch }));
    setMessage(null);
    if (field) setErrors((e) => ({ ...e, [field]: undefined }));
  }, []);

  /** Null makes it a personal deck: without a subject, without units and only for the person. */
  const setSubject = (subjectId: number | null) => {
    if (saving.current) return;
    const units = new Set(subjects.find((s) => s.subjectId === subjectId)?.units.map((u) => u.unitId));
    const foreign = form.cards.some((c) => c.unitId !== null && !units.has(c.unitId));
    const cards = foreign ? form.cards.map((c) => (c.unitId === null || units.has(c.unitId) ? c : { ...c, unitId: null })) : form.cards;
    const isPersonal = subjectId === null;
    change({ subjectId, isPersonal, cards, ...(isPersonal && { visibility: 'private' }) }, 'subjectId');
    if (foreign) setMessage({ tone: 'info', text: subjectId === null ? UNITS_LEFT_OUT : UNITS_REMOVED });
  };

  const forgetError = (key: string) => setCardErrors(({ [key]: _, ...rest }) => rest);
  const saveCard = (card: FormCard) => {
    if (saving.current) return;
    change({ cards: withCard(form.cards, card) }, 'cards');
    forgetError(card.key);
  };
  /** Imported cards, already checked, after the ones there are. */
  const addCards = (cards: FormCard[]) => {
    if (saving.current) return;
    change({ cards: [...form.cards, ...cards] }, 'cards');
    setMessage({ tone: 'info', text: `${cards.length === 1 ? 'Se agregó 1 tarjeta' : `Se agregaron ${cards.length} tarjetas`} del archivo.` });
  };
  const removeCard = (key: string) => {
    if (saving.current) return;
    change({ cards: form.cards.filter((c) => c.key !== key) });
    forgetError(key);
  };

  const showProblem = (err: unknown) => {
    const problem = problemOf(err, form.cards);
    setErrors(problem.errors);
    setCardErrors(problem.cardErrors);
    setMessage(problem.message);
  };
  /** Resolves to whether it was saved without problems. */
  const store = async (work: Save): Promise<boolean> => {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const problem = await work(form);
      latest.current.saved = form;
      setSaved(form);
      if (problem) showProblem(problem);
      return problem === null;
    } catch (err) {
      showProblem(err);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  /** Resolves to whether the form is done: published, or waiting to be. */
  const submit = async (): Promise<boolean> => {
    const missing = checkDeck(form);
    const unfinished = unfinishedCards(form.cards, published?.cards);
    const first = form.cards.findIndex((c) => unfinished[c.key]);
    setErrors(missing);
    if (Object.keys(missing).length === 0 && first < 0) return store(save);
    setCardErrors((shown) => ({ ...shown, ...unfinished }));
    setMessage({ tone: 'error', text: [...Object.values(missing), ...(first < 0 ? [] : [`Falta completar la tarjeta ${first + 1}.`])].join(' ') });
    return false;
  };

  return {
    form, dirty: form !== saved, unsaved, writing, errors, cardErrors, message, busy, change, setSubject, saveCard, addCards, removeCard, submit, store,
    countThatFit: (cards: FormCard[]) => countThatFit(cards, form, published),
  };
}
