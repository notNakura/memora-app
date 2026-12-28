// State of Crear evaluación (30).
import { useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { errorMessage } from '../teacher/texts';
import { type AssessmentForm, checkForm, decksOf, fitQuestions, type FormErrors, type FormSection, titleFor } from './form';

type Message = { tone: 'info' | 'error'; text: string };

export const adjustedNotice = (available: string) =>
  `Este mazo solo tiene ${available} ${available === '1' ? 'tarjeta que puede ser pregunta' : 'tarjetas que pueden ser preguntas'}: ajustamos el número.`;

/** `sections` is null when editing an assessment that exists. `save` rejects when nothing was saved. */
export function useAssessmentForm(
  initial: AssessmentForm,
  sections: FormSection[] | null,
  save: (form: AssessmentForm) => Promise<void>,
  isPublished = false,
) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  /** Changes at once, unlike `busy`: a double tap must not create it twice. */
  const saving = useRef(false);

  const change = (patch: Partial<AssessmentForm>) => {
    if (saving.current) return;
    setForm((f) => ({ ...f, ...patch }));
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((field) => [field, undefined])) }));
    setMessage(null);
  };

  /** Whether the number of questions had to go down to the cards of the deck. */
  const fit = (candidate: AssessmentForm): boolean => {
    const available = sections && fitQuestions(candidate, sections);
    if (!available) return false;
    change({ questionCount: available });
    setMessage({ tone: 'info', text: adjustedNotice(available) });
    return true;
  };

  const setDeck = (deckId: number | null, sectionId = form.sectionId) => {
    const names = (sections ?? []).flatMap((s) => s.decks.map((d) => titleFor(d.name)));
    const deck = decksOf(sections ?? [], sectionId).find((d) => d.deckId === deckId);
    // The title follows the deck until the teacher writes their own.
    const follows = !form.title.trim() || names.includes(form.title);
    const patch = { sectionId, deckId, ...(follows && { title: deck ? titleFor(deck.name) : '' }) };
    change(patch);
    fit({ ...form, ...patch });
  };
  const setSection = (sectionId: number) => {
    const decks = decksOf(sections ?? [], sectionId);
    const kept = decks.find((d) => d.deckId === form.deckId) ?? (decks.length === 1 ? decks[0] : undefined);
    setDeck(kept?.deckId ?? null, sectionId);
  };

  /** Resolves to whether it was saved. */
  const submit = async (): Promise<boolean> => {
    if (saving.current || fit(form)) return false;
    const missing = checkForm(form, sections, new Date(), isPublished);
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
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      setMessage({ tone: 'error', text: [errorMessage(err), ...Object.values(fields)].join(' ') });
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return { form, errors, message, busy, isPublished, dirty: form !== saved, change, setSection, setDeck, fitCount: () => void fit(form), submit };
}
