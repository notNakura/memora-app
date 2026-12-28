// State of Nuevo mazo (19).
import { useCallback, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { errorMessage } from '../teacher/texts';
import { checkDeck, type DeckErrors, type DeckForm, type FormCard, type FormSubject, splitErrors } from './deckForm';

export const UNITS_REMOVED = 'Las unidades eran de la otra materia: tus tarjetas quedaron sin unidad.';

type Message = { tone: 'info' | 'error'; text: string };

/** `save` rejects with an ApiError when the deck was not published. */
export function useDeckForm(initial: DeckForm, subjects: FormSubject[], save: (form: DeckForm) => Promise<void>) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<DeckErrors>({});
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  /** Changes at once, unlike the state: a double tap must not send the deck twice. */
  const saving = useRef(false);

  const change = useCallback((patch: Partial<DeckForm>, field?: keyof DeckErrors) => {
    setForm((f) => ({ ...f, ...patch }));
    setMessage(null);
    if (field) setErrors((e) => ({ ...e, [field]: undefined }));
  }, []);

  const setSubject = (subjectId: number) => {
    const units = new Set(subjects.find((s) => s.subjectId === subjectId)?.units.map((u) => u.unitId));
    const foreign = form.cards.some((c) => c.unitId !== null && !units.has(c.unitId));
    const cards = foreign ? form.cards.map((c) => (c.unitId === null || units.has(c.unitId) ? c : { ...c, unitId: null })) : form.cards;
    change({ subjectId, cards }, 'subjectId');
    if (foreign) setMessage({ tone: 'info', text: UNITS_REMOVED });
  };

  const forgetError = (key: string) => setCardErrors(({ [key]: _, ...rest }) => rest);
  /** Replaces the card with the same key, or adds it at the end. */
  const saveCard = (card: FormCard) => {
    const known = form.cards.some((c) => c.key === card.key);
    change({ cards: known ? form.cards.map((c) => (c.key === card.key ? card : c)) : [...form.cards, card] }, 'cards');
    forgetError(card.key);
  };
  const removeCard = (key: string) => {
    change({ cards: form.cards.filter((c) => c.key !== key) });
    forgetError(key);
  };

  /** Resolves to whether the deck was published. */
  const submit = async (): Promise<boolean> => {
    if (saving.current) return false;
    const missing = checkDeck(form);
    setErrors(missing);
    if (Object.keys(missing).length > 0) {
      setMessage({ tone: 'error', text: Object.values(missing).join(' ') });
      return false;
    }
    saving.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await save(form);
      setSaved(form);
      return true;
    } catch (err) {
      const { deck, cards } = splitErrors(err instanceof ApiError ? err.fields : {}, form.cards);
      const { name, subjectId, ...others } = deck;
      setErrors({ name, subjectId });
      setCardErrors(cards);
      setMessage({ tone: 'error', text: [errorMessage(err), ...Object.values(others)].join(' ') });
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return { form, dirty: form !== saved, errors, cardErrors, message, busy, change, setSubject, saveCard, removeCard, submit };
}
