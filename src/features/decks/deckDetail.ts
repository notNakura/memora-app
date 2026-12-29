// Data and local changes of Detalle del mazo (18). What is on the phone works offline; adding, removing and the
// personal exam date are rows of deck_subscription, sent by the sync engine (docs/07_sincronizacion.md).
import type { DeckDetail } from '../../services/api/decks';
import { runExclusive, type SyncDatabase, withForeignKeysOff } from '../../services/sync/database';
import { recordChange } from '../../services/sync/recordChange';
import { type CardPicture, localPicture, pictureOf } from '../cardImages/zones';
import { type DeckRole, readDeckRow } from './deckList';
import { type LockedUnit, readLockedUnits } from './lockedUnits';

export type DeckContent = Pick<
  DeckDetail,
  'name' | 'visibility' | 'authorName' | 'isOwn' | 'cardCount' | 'isEndorsed' | 'endorsedBy' | 'units'
> & {
  /** Null in a personal deck. */
  subjectId: number | null;
  subjectName: string | null;
  preview: PreviewCard[];
};
export const isPersonal = ({ subjectId }: Pick<DeckContent, 'subjectId'>) => subjectId === null;

type PreviewCard = { cardId: number; front: string; back: string; picture: CardPicture | null };

/** What the person does with the deck, known by the phone even when the deck itself is not downloaded. */
export type DeckStudy = {
  isAssigned: boolean;
  isAdded: boolean;
  /** Days as YYYY-MM-DD. `mine` may be past; `teacher` and `next`, the one in use, are from today on. */
  exam: { mine: string | null; teacher: string | null; next: string | null };
  lockedUnits: LockedUnit[];
};

export type LocalDeck = {
  /** Null when the deck is not on the phone. */
  content: DeckContent | null;
  /** Still on the phone, but nobody can study it. */
  removed: 'hidden' | 'deleted' | null;
  study: DeckStudy;
};

export type DeckScope = { userId: number; institutionId: number | null; role: DeckRole; deckId: number };

/** As many as the server shows. */
const PREVIEW_CARDS = 3;
const day = (date: string | null | undefined) => date?.slice(0, 10) ?? null;

export async function readLocalDeck(db: SyncDatabase, scope: DeckScope, today = new Date()): Promise<LocalDeck> {
  const { userId, role, deckId } = scope;
  const flags = await db.getFirstAsync<{ is_hidden: number; is_deleted: number }>(
    'SELECT is_hidden, is_deleted FROM deck WHERE deck_id = ?',
    [deckId],
  );
  const subscription = await db.getFirstAsync<{ exam_date: string | null }>(
    'SELECT exam_date FROM deck_subscription WHERE student_id = ? AND deck_id = ?',
    [userId, deckId],
  );
  const row = await readDeckRow(db, { ...scope, today }, deckId);
  const locked = role === 'student' && row ? await readLockedUnits(db, userId, today) : null;
  const study: DeckStudy = {
    isAssigned: Boolean(row?.is_assigned),
    isAdded: subscription !== null,
    exam: { mine: day(subscription?.exam_date), teacher: day(row?.teacher_exam_date), next: day(row?.exam_date) },
    lockedUnits: locked?.get(deckId) ?? [],
  };
  const removed = flags?.is_deleted ? 'deleted' : flags?.is_hidden ? 'hidden' : null;
  if (!row) return { content: null, removed, study };

  const units = await db.getAllAsync<DeckContent['units'][number]>(
    `SELECT u.unit_id AS unitId, u.number, u.name, COUNT(*) AS cardCount
       FROM card c LEFT JOIN unit u ON u.unit_id = c.unit_id
      WHERE c.deck_id = ? AND c.is_active GROUP BY u.unit_id ORDER BY u.number IS NULL, u.number`,
    [deckId],
  );
  const preview = await db.getAllAsync<Omit<PreviewCard, 'picture'> & { imageId: string | null; zones: string | null }>(
    `SELECT card_id AS cardId, front, back, image_id AS imageId, image_zones AS zones FROM card WHERE deck_id = ? AND is_active ORDER BY card_id LIMIT ${PREVIEW_CARDS}`,
    [deckId],
  );
  return {
    content: {
      name: row.name,
      visibility: row.visibility,
      subjectId: row.subject_id,
      subjectName: row.subject_name,
      authorName: row.author_name,
      isOwn: Boolean(row.is_own),
      cardCount: row.total,
      isEndorsed: Boolean(row.is_endorsed),
      // The teacher's name is not downloaded.
      endorsedBy: null,
      units,
      preview: preview.map(({ imageId, zones, ...card }) => ({ ...card, picture: localPicture(imageId, zones) })),
    },
    removed,
    study,
  };
}

export const contentOf = ({ subject, preview, ...deck }: DeckDetail): DeckContent => ({
  ...deck,
  preview: preview.map((card) => ({ cardId: card.cardId, front: card.front, back: card.back, picture: pictureOf(card) })),
  subjectId: subject.subjectId,
  subjectName: subject.name,
});

type Subscription = Pick<DeckScope, 'userId' | 'deckId'>;
const keyOf = ({ userId, deckId }: Subscription) => ({ student_id: userId, deck_id: deckId });
const recordId = ({ userId, deckId }: Subscription) => `${userId}:${deckId}`;

/** The deck arrives with the next sync, so its row may not exist yet: that is why foreign keys are off. */
export const addDeck = (db: SyncDatabase, deck: Subscription) =>
  withForeignKeysOff(db, () => recordChange(db, 'deck_subscription', recordId(deck), 'insert', keyOf(deck)));

/** Only the subscription goes: card_state and review_log keep the progress. */
export const removeDeck = (db: SyncDatabase, deck: Subscription) =>
  runExclusive(db, () => recordChange(db, 'deck_subscription', recordId(deck), 'delete', keyOf(deck)));

/** Own deck, or already assigned to the person when it was added: they never added it, only gave it a date. */
const ONLY_FOR_THE_DATE = `
SELECT 1 FROM deck_subscription ds JOIN deck d ON d.deck_id = ds.deck_id
 WHERE ds.student_id = ? AND ds.deck_id = ? AND (d.author_id = ds.student_id OR EXISTS (
   SELECT 1 FROM deck_assignment da
     JOIN section s ON s.section_id = da.section_id AND NOT s.is_archived
     JOIN enrollment e ON e.section_id = da.section_id AND e.student_id = ds.student_id AND e.status = 'active'
    WHERE da.deck_id = ds.deck_id AND datetime(da.assigned_at) <= datetime(ds.subscribed_at)
      AND datetime(e.enrolled_at) <= datetime(ds.subscribed_at)))`;

/**
 * Personal exam date (RF-30), also of assigned and own decks. Null removes it: a deck the person added stays, and one
 * that only had the date is left as before, so it does not show up in Mis mazos if the teacher unassigns it.
 */
export const saveExamDate = (db: SyncDatabase, deck: Subscription, date: string | null) =>
  runExclusive(db, async () => {
    if (date === null && (await db.getFirstAsync(ONLY_FOR_THE_DATE, [deck.userId, deck.deckId]))) {
      await recordChange(db, 'deck_subscription', recordId(deck), 'delete', keyOf(deck));
      return;
    }
    const exists = await db.getFirstAsync('SELECT 1 FROM deck_subscription WHERE student_id = ? AND deck_id = ?', [
      deck.userId,
      deck.deckId,
    ]);
    // A second tap on "Quitar mi fecha": the first one already left it as before.
    if (!exists && date === null) return;
    if (!exists) await recordChange(db, 'deck_subscription', recordId(deck), 'insert', keyOf(deck));
    // Apart from the insert, which the server ignores when another phone had already added the deck.
    await recordChange(db, 'deck_subscription', recordId(deck), 'update', { ...keyOf(deck), exam_date: date });
  });

/**
 * clientId of a copy the server has not confirmed. It is kept in the database, so a retry after closing the app does not
 * create another copy. The sync does not send it: the person decides whether to try again.
 */
export const copyClientId = (db: SyncDatabase, { userId, institutionId, deckId }: DeckScope, newId: () => string) =>
  runExclusive(db, async () => {
    const saved = await db.getFirstAsync<{ record_id: string }>(
      `SELECT record_id FROM pending_change WHERE table_name = 'deck'
          AND user_id = ? AND json_extract(payload_json, '$.source_deck_id') = ?`,
      [userId, deckId],
    );
    if (saved) return saved.record_id;
    return recordChange(db, 'deck', newId(), 'insert', { author_id: userId, institution_id: institutionId, source_deck_id: deckId });
  });

/** The copy is confirmed, or that clientId can no longer be used. */
export const forgetCopy = (db: SyncDatabase, clientId: string) =>
  runExclusive(db, () => db.runAsync("DELETE FROM pending_change WHERE table_name = 'deck' AND record_id = ?", [clientId]));
