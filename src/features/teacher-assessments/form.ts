// Data and rules of Crear evaluación (30): the same checks as memora-api src/assessments/validation.ts (RF-18, CU-12).
import type { AssessmentSettings, AssessmentSummary, NewAssessment } from '../../services/api/teacherAssessments';
import type { SyncDatabase } from '../../services/sync/database';
import { fromServer } from './texts';

export const MAX_QUESTIONS = 200;
export const MAX_TITLE = 120;
/** How many questions are proposed when the deck has them. */
const USUAL_QUESTIONS = 15;

/** Numbers as they are being written; dates in ISO with zone. */
export type AssessmentForm = Omit<AssessmentSettings, 'minMastery' | 'totalTimeMin' | 'timePerQuestionSec'> & {
  sectionId: number | null;
  deckId: number | null;
  questionCount: string;
  minMastery: string;
  totalTimeMin: string;
  timePerQuestionSec: string;
};
export type FormErrors = Partial<Record<keyof AssessmentForm, string>>;

export type SectionDeck = {
  deckId: number;
  name: string;
  /** Active cards that can be a question; the server has the last word. */
  cardCount: number;
};
export type FormSection = { sectionId: number; name: string; decks: SectionDeck[] };

/** The teacher's current sections in the institution with their assigned decks, from the phone. */
export async function readSections(db: SyncDatabase, userId: number, institutionId: number): Promise<FormSection[]> {
  const rows = await db.getAllAsync<{ sectionId: number; section: string; deckId: number | null; deck: string; cardCount: number }>(
    `SELECT s.section_id AS sectionId, subj.code || ' · ' || s.name || COALESCE(' · ' || t.name, '') AS section,
            d.deck_id AS deckId, d.name AS deck,
            (SELECT COUNT(*) FROM card c WHERE c.deck_id = d.deck_id AND c.is_active AND c.type IN ('basic', 'cloze')) AS cardCount
       FROM section s JOIN subject subj ON subj.subject_id = s.subject_id
       JOIN area a ON a.area_id = subj.area_id AND a.institution_id = ?
       LEFT JOIN academic_term t ON t.term_id = s.term_id
       LEFT JOIN deck_assignment da ON da.section_id = s.section_id
       LEFT JOIN deck d ON d.deck_id = da.deck_id AND NOT d.is_deleted AND NOT d.is_hidden
      WHERE s.teacher_id = ? AND NOT s.is_archived ORDER BY t.starts_on DESC, subj.code, s.name, d.name`,
    [institutionId, userId],
  );
  const sections = new Map<number, FormSection>();
  for (const { sectionId, section, deckId, deck, cardCount } of rows) {
    if (!sections.has(sectionId)) sections.set(sectionId, { sectionId, name: section, decks: [] });
    if (deckId !== null) sections.get(sectionId)?.decks.push({ deckId, name: deck, cardCount });
  }
  return [...sections.values()];
}

export const decksOf = (sections: FormSection[], sectionId: number | null) =>
  sections.find((s) => s.sectionId === sectionId)?.decks ?? [];

export const titleFor = (deckName: string) => `Evaluación ${deckName}`.slice(0, MAX_TITLE);

/** With its only section and its only deck already chosen. */
export function newForm(sections: FormSection[], wanted: number | null): AssessmentForm {
  const section = sections.find((s) => s.sectionId === wanted) ?? (sections.length === 1 ? sections[0] : undefined);
  const deck = section?.decks.length === 1 ? section.decks[0] : undefined;
  return {
    sectionId: section?.sectionId ?? null,
    deckId: deck?.deckId ?? null,
    title: deck ? titleFor(deck.name) : '',
    questionCount: String(deck && deck.cardCount > 0 ? Math.min(USUAL_QUESTIONS, deck.cardCount) : USUAL_QUESTIONS),
    minMastery: '80',
    totalTimeMin: '',
    timePerQuestionSec: '',
    opensAt: null,
    closesAt: null,
    updatesCards: true,
    createsPlan: true,
    allowsRetake: true,
    showGrade: false,
  };
}

const numberText = (value: number | null) => (value === null ? '' : String(value));

export const formOf = (a: AssessmentSummary): AssessmentForm => ({
  sectionId: a.sectionId,
  deckId: a.deckId,
  title: a.title,
  questionCount: String(a.questionCount),
  minMastery: String(a.minMastery),
  totalTimeMin: numberText(a.totalTimeMin),
  timePerQuestionSec: numberText(a.timePerQuestionSec),
  opensAt: fromServer(a.opensAt),
  closesAt: fromServer(a.closesAt),
  updatesCards: a.updatesCards,
  createsPlan: a.createsPlan,
  allowsRetake: a.allowsRetake,
  showGrade: a.showGrade,
});

/** Never more questions than cards (CU-12 3a); null when there is nothing to adjust. */
export function fitQuestions({ sectionId, deckId, questionCount }: AssessmentForm, sections: FormSection[]): string | null {
  const available = decksOf(sections, sectionId).find((d) => d.deckId === deckId)?.cardCount ?? 0;
  return available > 0 && Number(questionCount) > available ? String(available) : null;
}

const isBetween = (text: string, min: number, max: number) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;

/** What the server no longer lets change: the rules its students already saw when it opened, or were graded with. */
export function lockedFields({ phase, hasAttempts }: Pick<AssessmentSummary, 'phase' | 'hasAttempts'>): (keyof AssessmentSettings)[] {
  if (phase !== 'open' && !hasAttempts) return [];
  return ['minMastery', 'updatesCards', 'createsPlan', 'allowsRetake', ...(phase === 'open' ? ['opensAt' as const] : []), ...(hasAttempts ? ['showGrade' as const] : [])];
}

/** A draft keeps a closing date that went by: another one is only needed to publish it. */
export const hasClosed = ({ closesAt }: Pick<AssessmentForm, 'closesAt'>, now = new Date()) =>
  closesAt !== null && Date.parse(closesAt) <= now.getTime();

/** `sections` is null when editing: neither they nor the number of questions change there. */
export function checkForm(form: AssessmentForm, sections: FormSection[] | null, now = new Date(), isPublished = false): FormErrors {
  const errors: FormErrors = {};
  if (isPublished && !form.opensAt) errors.opensAt = 'Fija la fecha de apertura.';
  if (isPublished && !form.closesAt) errors.closesAt = 'Fija la fecha de cierre.';
  if (sections) {
    const decks = decksOf(sections, form.sectionId);
    if (form.sectionId === null) errors.sectionId = 'Elige una sección.';
    else if (!decks.some((d) => d.deckId === form.deckId)) errors.deckId = 'Elige un mazo asignado a esta sección.';
    if (!isBetween(form.questionCount, 1, MAX_QUESTIONS)) errors.questionCount = `Elige entre 1 y ${MAX_QUESTIONS} preguntas.`;
  }
  if (!form.title.trim()) errors.title = 'Escribe el título de la evaluación.';
  if (!isBetween(form.minMastery, 50, 100)) errors.minMastery = 'El mínimo de aciertos debe estar entre 50 y 100.';
  if (form.totalTimeMin && !isBetween(form.totalTimeMin, 1, 600)) errors.totalTimeMin = 'El tiempo total debe estar entre 1 y 600 minutos.';
  if (form.timePerQuestionSec && !isBetween(form.timePerQuestionSec, 5, 3600)) {
    errors.timePerQuestionSec = 'El tiempo por pregunta debe estar entre 5 y 3600 segundos.';
  }
  if (form.closesAt && form.opensAt && Date.parse(form.closesAt) <= Date.parse(form.opensAt)) {
    errors.closesAt = 'El cierre debe ser posterior a la apertura.';
  } else if (isPublished && hasClosed(form, now)) errors.closesAt = 'La fecha de cierre ya pasó: elige una posterior.';
  return errors;
}

const settingsOf = ({ sectionId: _s, deckId: _d, questionCount: _q, ...form }: AssessmentForm): AssessmentSettings => ({
  ...form,
  title: form.title.trim(),
  minMastery: Number(form.minMastery),
  totalTimeMin: form.totalTimeMin ? Number(form.totalTimeMin) : null,
  timePerQuestionSec: form.timePerQuestionSec ? Number(form.timePerQuestionSec) : null,
});

/** A form that passed checkForm. */
export const inputOf = (form: AssessmentForm): NewAssessment => ({
  ...settingsOf(form),
  sectionId: form.sectionId as number,
  deckId: form.deckId as number,
  questionCount: Number(form.questionCount),
});

const differences = (before: AssessmentSettings, after: AssessmentSettings) =>
  (Object.keys(before) as (keyof AssessmentSettings)[]).filter((field) => before[field] !== after[field]);

/** Only what changed; null without changes. */
export function changesOf(base: AssessmentForm, form: AssessmentForm): Partial<AssessmentSettings> | null {
  const after = settingsOf(form);
  const changed = differences(settingsOf(base), after);
  return changed.length > 0 ? Object.fromEntries(changed.map((field) => [field, after[field]])) : null;
}

/** Whether it is what this creation would leave. An older draft can be alike: the caller tells them apart. */
export const isDraftOf = (draft: AssessmentSummary, input: NewAssessment) =>
  draft.status === 'draft' &&
  draft.sectionId === input.sectionId &&
  draft.deckId === input.deckId &&
  draft.questionCount <= input.questionCount &&
  differences(settingsOf(formOf(draft)), input).length === 0;
