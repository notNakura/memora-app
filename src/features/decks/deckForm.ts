// Data and rules of Nuevo mazo (19): the same checks as memora-api src/decks/validation.ts, so what is missing is said
// before sending anything (RF-05, RF-07, CU-05, CU-06).
import type { CardInput, CatalogDeck, DeckInput } from '../../services/api/decks';
import type { SyncDatabase } from '../../services/sync/database';
import type { CardType } from '../review/cardContent';
import { type DeckRole, localDay, MY_SECTIONS } from './deckList';

export const MAX_CARDS = 500;
export const GAP = '____';
const MAX_TEXT = 2000;
export const MAX_OPTION = 255;

/** `key` identifies the card on the screen: a card not published yet has no id. */
export type FormCard = Omit<CardInput, 'type'> & { key: string; type: CardType };
export type DeckForm = { name: string; subjectId: number | null; visibility: CatalogDeck['visibility']; cards: FormCard[] };

let lastKey = 0;
export const newKey = () => `card-${++lastKey}`;

export type FormSubject = {
  subjectId: number;
  name: string;
  /** Sections of the person in the subject: who sees a deck shared with "Mi sección". */
  sections: string[];
  units: { unitId: number; number: number; name: string }[];
};
export type FormScope = { userId: number; institutionId: number; role: DeckRole };

/** Subjects of the person's sections in the institution, the only ones the server accepts, with their units. */
export async function readFormSubjects(db: SyncDatabase, { userId, institutionId, role }: FormScope): Promise<FormSubject[]> {
  const sections = await db.getAllAsync<{ subjectId: number; name: string; section: string }>(
    `WITH me (user_id, institution_id, today) AS (VALUES (?, ?, ?))
     SELECT subj.subject_id AS subjectId, subj.name, s.name AS section
       FROM section s JOIN subject subj ON subj.subject_id = s.subject_id JOIN area a ON a.area_id = subj.area_id
       JOIN me ON me.institution_id = a.institution_id
      WHERE s.section_id IN (${MY_SECTIONS[role]}) ORDER BY subj.name, s.name`,
    [userId, institutionId, localDay(new Date())],
  );
  const subjects = new Map<number, FormSubject>();
  for (const { subjectId, name, section } of sections) {
    const known = subjects.get(subjectId);
    if (known) known.sections.push(section);
    else subjects.set(subjectId, { subjectId, name, sections: [section], units: [] });
  }
  const units = await db.getAllAsync<FormSubject['units'][number] & { subjectId: number }>(
    'SELECT subject_id AS subjectId, unit_id AS unitId, number, name FROM unit ORDER BY number',
    [],
  );
  for (const { subjectId, ...unit } of units) subjects.get(subjectId)?.units.push(unit);
  return [...subjects.values()];
}

export type CardErrors = Partial<Record<'front' | 'back' | 'options', string>>;

export function checkCard({ type, front, back, options }: Omit<FormCard, 'key'>): CardErrors {
  const errors: CardErrors = {};
  if (!front) errors.front = type === 'cloze' ? 'Escribe la frase.' : 'Escribe la pregunta.';
  else if (front.length > MAX_TEXT) errors.front = `Puede tener hasta ${MAX_TEXT} caracteres.`;
  else if (type === 'cloze' && !front.includes(GAP)) errors.front = 'Marca el espacio que hay que completar.';

  if (type === 'ordering' && (back.split('|').length < 2 || back.split('|').some((step) => !step.trim()))) {
    errors.back = 'Escribe al menos dos pasos.';
  } else if (!back) errors.back = 'Escribe la respuesta.';
  else if (back.length > MAX_TEXT) errors.back = `Puede tener hasta ${MAX_TEXT} caracteres.`;

  if (options.length > 0) {
    if (options.some((o) => o.text.length > MAX_OPTION)) {
      errors.options = `Con opciones incorrectas, la respuesta y cada opción pueden tener hasta ${MAX_OPTION} caracteres.`;
    } else if (new Set(options.map((o) => o.text.toLowerCase())).size < options.length) {
      errors.options = 'Hay opciones repetidas o iguales a la respuesta.';
    }
  }
  return errors;
}

export type DeckErrors = Partial<Record<'name' | 'subjectId' | 'cards', string>>;

/** The cards were checked one by one when they were written. */
export function checkDeck({ name, subjectId, cards }: DeckForm): DeckErrors {
  const errors: DeckErrors = {};
  if (!name.trim()) errors.name = 'Escribe el nombre del mazo.';
  if (subjectId === null) errors.subjectId = 'Elige una materia.';
  if (cards.length === 0) errors.cards = 'Agrega al menos una tarjeta.';
  return errors;
}

const toInput = ({ type, unitId, front, back, options }: FormCard) => ({ type, unitId, front, back, options }) as CardInput;

export const toDeckInput = ({ name, subjectId, visibility, cards }: DeckForm): DeckInput => ({
  subjectId: subjectId as number,
  name: name.trim(),
  visibility,
  cards: cards.map(toInput),
});

/**
 * The server names a card by its place in the request ("cards.2.back": "Tarjeta 3: falta el reverso."); here each message
 * goes to its card. `sent` are the cards in the order they were sent.
 */
export function splitErrors(fields: Record<string, string>, sent: FormCard[]) {
  const deck: Record<string, string> = {};
  const cards: Record<string, string> = {};
  for (const [field, message] of Object.entries(fields)) {
    const card = sent[Number(/^cards\.(\d+)\./.exec(field)?.[1] ?? -1)];
    if (!card) deck[field] = message;
    else {
      const text = message.replace(/^Tarjeta \d+: /, '');
      cards[card.key] ??= text.charAt(0).toUpperCase() + text.slice(1);
    }
  }
  return { deck, cards };
}
