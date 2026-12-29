// Data and rules of Nuevo mazo (19): the same checks as memora-api src/decks/validation.ts, so what is missing is said
// before sending anything (RF-05, RF-07, CU-05, CU-06).
import type { CardInput, CatalogDeck, DeckPatch, Zone } from '../../services/api/decks';
import type { Draft, DraftCard, DraftDeck } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import type { CardType } from '../review/cardContent';
import { type DeckRole, localDay, MY_SECTIONS } from './deckList';

export const MAX_CARDS = 500;
export const GAP = '____';
const MAX_TEXT = 2000;
export const MAX_OPTION = 255;
export const MAX_STEPS = 20;
export const MAX_ZONES = 20;
export const MAX_ZONE_TEXT = 100;
const MAX_IMAGES = 50;

/** `key` identifies the card on the screen; `cardId` is the one of the server, missing until it is published. */
export type FormCard = Required<Pick<CardInput, 'unitId' | 'front' | 'back' | 'options'>> &
  Pick<DraftCard, 'photo' | 'imageId' | 'zones'> & { key: string; cardId?: number; type: CardType };
/** `isPersonal`: it has no subject because the person wants it so, and not because they have not chosen one yet. */
export type DeckForm = { name: string; subjectId: number | null; isPersonal: boolean; visibility: CatalogDeck['visibility']; cards: FormCard[] };

let lastKey = 0;
export const newKey = () => `card-${++lastKey}`;

export type FormSubject = {
  subjectId: number;
  name: string;
  /** Sections of the person in the subject: who sees a deck shared with "Mi sección". */
  sections: string[];
  units: { unitId: number; number: number; name: string }[];
};
export type FormScope = { userId: number; institutionId: number | null; role: DeckRole };

/** Who the deck is saved for: a personal one belongs to no institution, whichever is active. */
export const ownerOf = ({ userId, institutionId }: FormScope, { isPersonal }: Pick<DeckForm, 'isPersonal'>) => ({ userId, institutionId: isPersonal ? null : institutionId });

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

/** The options of a card with wrong ones; without them the server takes answers of other cards. */
export const optionsOf = (correct: string, wrong: string[]): FormCard['options'] =>
  wrong.length > 0 ? [{ text: correct, isCorrect: true }, ...wrong.map((text) => ({ text, isCorrect: false }))] : [];

export const NO_GAP = 'Marca el espacio que hay que completar.';
export const FEW_STEPS = 'Escribe al menos dos pasos.';
export const NO_PHOTO = 'Elige una foto.';
export const NO_ZONES = 'Marca al menos una zona de la foto.';
export type CardErrors = Partial<Record<'front' | 'back' | 'options' | 'photo' | 'zones', string>>;

function checkZones({ photo, imageId, zones = [] }: Omit<FormCard, 'key'>): CardErrors {
  if (!photo && !imageId) return { photo: NO_PHOTO };
  if (zones.length === 0) return { zones: NO_ZONES };
  const empty = zones.findIndex((zone) => !zone.text.trim());
  if (empty >= 0) return { zones: `Escribe qué hay en la zona ${empty + 1}.` };
  // The server keeps them together as the answer.
  if (zones.map((zone) => zone.text).join(' · ').length > MAX_TEXT) return { zones: 'Los textos de las zonas son demasiado largos en total. Acorta algunos.' };
  return {};
}

export function checkCard(card: Omit<FormCard, 'key'>): CardErrors {
  const { type, front, back, options } = card;
  const errors: CardErrors = {};
  if (!front) errors.front = type === 'cloze' ? 'Escribe la frase.' : 'Escribe la pregunta.';
  else if (front.length > MAX_TEXT) errors.front = `Puede tener hasta ${MAX_TEXT} caracteres.`;
  else if (type === 'cloze' && !front.includes(GAP)) errors.front = NO_GAP;
  if (type === 'image_occlusion') return { ...errors, ...checkZones(card) };

  if (type === 'ordering' && (back.split('|').length < 2 || back.split('|').some((step) => !step.trim()))) {
    errors.back = FEW_STEPS;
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
export function checkDeck({ name, subjectId, isPersonal, cards }: DeckForm): DeckErrors {
  const errors: DeckErrors = {};
  if (!name.trim()) errors.name = 'Escribe el nombre del mazo.';
  if (subjectId === null && !isPersonal) errors.subjectId = 'Elige una materia.';
  if (cards.length === 0) errors.cards = 'Agrega al menos una tarjeta.';
  if (new Set(cards.flatMap((c) => c.imageId ?? c.photo ?? [])).size > MAX_IMAGES) {
    errors.cards = `Un mazo puede tener hasta ${MAX_IMAGES} fotos distintas. Quita algunas o repártelas en otro mazo.`;
  }
  return errors;
}

/**
 * First problem of each card left half written when the phone closed the app; the others were checked when they were
 * saved. The ones that are as `published` were accepted by the server.
 */
export function unfinishedCards(cards: FormCard[], published: FormCard[] = []): Record<string, string> {
  const accepted = new Map(published.map((c) => [c.cardId, contentOf(c)]));
  const problems = cards.flatMap((card) => {
    if (card.cardId !== undefined && accepted.get(card.cardId) === contentOf(card)) return [];
    const [problem] = Object.values(checkCard(card));
    return problem ? [[card.key, problem]] : [];
  });
  return Object.fromEntries(problems);
}

/** Replaces the card with the same key, or adds it at the end. */
export const withCard = (cards: FormCard[], card: FormCard) =>
  cards.some((c) => c.key === card.key) ? cards.map((c) => (c.key === card.key ? card : c)) : [...cards, card];

/** What the server reads of a card, always in the same order, to compare it too. */
const toInput = ({ type, unitId, front, back, options, imageId, zones = [] }: FormCard): CardInput =>
  type === 'image_occlusion'
    ? { type, unitId, front, imageId, zones: zones.map(({ x, y, width, height, text }) => ({ x, y, width, height, text })) }
    : { type, unitId, front, back, options };

export const toDraft = ({ name, subjectId, visibility, cards }: DeckForm): DraftDeck => ({
  subjectId,
  name: name.trim(),
  visibility,
  cards: cards.map((card) => ({ ...toInput(card), ...(card.type === 'image_occlusion' && card.photo && { photo: card.photo }) })),
});

/** A draft opened again; its subject is asked again when the person can no longer use it. */
export const fromDraft = ({ deck: { subjectId, cards, ...deck }, isPersonal }: Pick<Draft, 'deck' | 'isPersonal'>, subjects: FormSubject[]): DeckForm => ({
  ...deck,
  isPersonal,
  subjectId: subjects.some((s) => s.subjectId === subjectId) ? subjectId : null,
  cards: cards.map((card) => ({ back: '', options: [], ...card, key: newKey() })),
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

/** `subject` is null in a personal deck. */
export type OwnDeck = { form: DeckForm; subject: FormSubject | null };

/** An own deck as the form shows it, with every card; null when it is not on the phone. */
export async function readOwnDeck(db: SyncDatabase, scope: FormScope, deckId: number): Promise<OwnDeck | null> {
  const deck = await db.getFirstAsync<Omit<DeckForm, 'cards' | 'isPersonal'> & { subjectName: string | null }>(
    `SELECT d.name, d.subject_id AS subjectId, d.visibility, s.name AS subjectName FROM deck d LEFT JOIN subject s ON s.subject_id = d.subject_id
      WHERE d.deck_id = ? AND d.author_id = ? AND NOT d.is_deleted AND NOT d.is_hidden`,
    [deckId, scope.userId],
  );
  if (!deck) return null;
  const { subjectName, ...data } = deck;
  const cards = await db.getAllAsync<Omit<FormCard, 'key' | 'options' | 'imageId' | 'zones'> & { cardId: number; imageId: string | null; zones: string | null }>(
    `SELECT card_id AS cardId, type, unit_id AS unitId, front, back, image_id AS imageId, image_zones AS zones FROM card WHERE deck_id = ? AND is_active ORDER BY card_id`,
    [deckId],
  );
  const options = await db.getAllAsync<{ cardId: number; text: string; isCorrect: number }>(
    `SELECT card_id AS cardId, text, is_correct AS isCorrect FROM card_option
      WHERE card_id IN (SELECT card_id FROM card WHERE deck_id = ?) ORDER BY option_id`,
    [deckId],
  );
  const byCard = new Map<number, FormCard['options']>();
  for (const { cardId, text, isCorrect } of options) byCard.set(cardId, [...(byCard.get(cardId) ?? []), { text, isCorrect: Boolean(isCorrect) }]);
  const units = await db.getAllAsync<FormSubject['units'][number]>(
    'SELECT unit_id AS unitId, number, name FROM unit WHERE subject_id = ? ORDER BY number',
    [data.subjectId],
  );
  // The person may have left the section since: then the subject is not among the ones they can choose.
  const mine = (await readFormSubjects(db, scope)).find((s) => s.subjectId === data.subjectId);
  return {
    form: {
      ...data,
      isPersonal: data.subjectId === null,
      cards: cards.map(({ imageId, zones, ...c }) => ({
        ...c,
        key: newKey(),
        options: byCard.get(c.cardId) ?? [],
        ...(imageId && { imageId, zones: JSON.parse(zones ?? '[]') as Zone[] }),
      })),
    },
    subject: data.subjectId === null ? null : (mine ?? { subjectId: data.subjectId, name: subjectName ?? '', sections: [], units }),
  };
}

const contentOf = (card: FormCard) => JSON.stringify(toInput(card));

/** What the edit sends: only what changed. `sent` are its cards, to match the errors of the server; null without changes. */
export function deckChanges(base: DeckForm, form: DeckForm): { patch: DeckPatch; sent: FormCard[] } | null {
  const before = new Map(base.cards.map((c) => [c.cardId, contentOf(c)]));
  const sent = form.cards.filter((c) => c.cardId === undefined || before.get(c.cardId) !== contentOf(c));
  const kept = new Set(form.cards.map((c) => c.cardId));
  const deletedCardIds = base.cards.flatMap((c) => (kept.has(c.cardId) ? [] : [c.cardId as number]));
  const patch: DeckPatch = {
    ...(form.name.trim() !== base.name && { name: form.name.trim() }),
    ...(form.visibility !== base.visibility && { visibility: form.visibility }),
    ...(sent.length > 0 && { cards: sent.map((c) => ({ ...toInput(c), cardId: c.cardId })) }),
    ...(deletedCardIds.length > 0 && { deletedCardIds }),
  };
  return Object.keys(patch).length > 0 ? { patch, sent } : null;
}

/** The server reads up to 1 MB per request; the rest is for the cards written after importing. */
export const MAX_SENT_BYTES = 900_000;
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * How many of the new cards, from the first one, the deck can take and still be saved, and what stops the others.
 * `published`: the deck the server has, of which only the changes are sent.
 */
export function countThatFit(cards: FormCard[], form: DeckForm, published?: DeckForm): { count: number; limit: 'cards' | 'size' | null } {
  let left = MAX_SENT_BYTES - bytesOf(published ? deckChanges(published, form)?.patch : toDraft(form));
  const large = cards.findIndex((card) => (left -= bytesOf(toInput(card)) + 1) < 0);
  const count = large < 0 ? cards.length : large;
  const free = Math.max(0, MAX_CARDS - form.cards.length);
  if (free < count) return { count: free, limit: 'cards' };
  return { count, limit: large < 0 ? null : 'size' };
}

/** The server may have added options to a card, never removed them. */
const isSameCard = (sent: FormCard, saved: FormCard) =>
  contentOf({ ...sent, options: [] }) === contentOf({ ...saved, options: [] }) &&
  sent.options.every((o) => saved.options.some((s) => s.text === o.text && s.isCorrect === o.isCorrect));

/**
 * The same edit over what the server has now: another phone may have changed the deck, or the answer of a previous try was
 * lost. What the person did not touch is as the server has it, and the new cards that did arrive take the id they were
 * given instead of being added again. Cards added from another phone are left alone. `gone`: cards the person changed and
 * another phone removed.
 */
export function rebase(base: DeckForm, form: DeckForm, now: DeckForm): { base: DeckForm; form: DeckForm; gone: FormCard[] } {
  const before = new Map(base.cards.map((c) => [c.cardId, contentOf(c)]));
  const current = new Map(now.cards.map((c) => [c.cardId, c]));
  const arrived = now.cards.filter((c) => !before.has(c.cardId));
  const gone: FormCard[] = [];
  const cards = form.cards.flatMap((card) => {
    if (card.cardId === undefined) {
      const at = arrived.findIndex((c) => isSameCard(card, c));
      return at < 0 ? [card] : [{ ...arrived.splice(at, 1)[0], key: card.key }];
    }
    const saved = current.get(card.cardId);
    if (before.get(card.cardId) === contentOf(card)) return saved ? [{ ...saved, key: card.key }] : [];
    if (!saved) gone.push(card);
    return [card];
  });
  const adopted = new Set(cards.map((c) => c.cardId));
  return {
    base: { ...now, cards: now.cards.filter((c) => before.has(c.cardId) || adopted.has(c.cardId)) },
    form: {
      ...form,
      name: form.name.trim() === base.name ? now.name : form.name,
      visibility: form.visibility === base.visibility ? now.visibility : form.visibility,
      cards,
    },
    gone,
  };
}

/** Changes to a published deck kept on the phone: `form` was written over `base`. */
export type SavedEdit = { base: DeckForm; form: DeckForm };

/** Those changes over the deck as it is now, to go on writing; null when there is nothing left to save. */
export function recoverEdit({ base, form }: SavedEdit, now: DeckForm): DeckForm | null {
  // The keys of an earlier run of the app may repeat the ones of this one.
  const edit = rebase(base, { ...form, cards: form.cards.map((c) => ({ ...c, key: newKey() })) }, now);
  if (edit.gone.length === 0 && !deckChanges(edit.base, edit.form)) return null;
  return { ...edit.form, cards: [...edit.form.cards, ...now.cards.filter((c) => !edit.base.cards.includes(c))] };
}
