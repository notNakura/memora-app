// Decks written on the phone and not published yet (docs/07_sincronizacion.md, "Borradores de mazos"). Each one is a row
// of pending_change with the whole deck; the sync publishes the ones the person asked to publish.
import { ApiError } from '../api/client';
import { type CardInput, type DeckInput, decksApi, withDeadline } from '../api/decks';
import { forgetUploads, uploadExpired, uploadPhotos } from '../cardImages/photos';
import { runExclusive, type SyncDatabase } from './database';
import { recordChange } from './recordChange';
import type { SyncDeps, SyncOutcome } from './syncNow';

/** `photo`: file of the phone (services/cardImages/photos.ts). With an `imageId` too, it was already sent. */
export type DraftCard = CardInput & { photo?: string };
export type DraftDeck = Omit<DeckInput, 'subjectId' | 'cards'> & { subjectId: number | null; cards: DraftCard[] };
/** `institutionId` is null for a personal deck, which belongs to no institution. */
export type DraftOwner = { userId: number; institutionId: number | null };

type Payload = {
  author_id: number;
  /** Told by the draft itself: its subject may be missing, or not on the phone while another account uses it. Null for a
   * personal deck; a draft of an institution whose subject is not chosen yet has it. */
  institution_id: number | null;
  /** The same one on every try, so a lost answer does not create the deck twice; null when the server spent it. */
  client_id: string | null;
  deck: DraftDeck;
  /** The person asked to publish it. */
  publish: boolean;
  /** It was sent and there was no answer: the server may have it, so it cannot change until that is known. */
  sent: boolean;
  /** Messages of the server by field, when it rejected it. */
  fields?: Record<string, string>;
};
type Row = { change_id: number; payload_json: string; rejected_reason: string | null };

export type Draft = Pick<Payload, 'deck' | 'publish' | 'sent'> & { isPersonal: boolean; rejected: { reason: string; fields: Record<string, string> } | null };

// The clientId of an unconfirmed copy is kept in the same table (features/decks/deckDetail.ts), without a deck.
const IS_DRAFT = `table_name = 'deck' AND json_extract(payload_json, '$.deck') IS NOT NULL AND user_id = ?`;

/** A slow phone connection may need this long to send 500 cards. */
const PUBLISH_WAIT_MS = 60_000;
export const SPENT_ID =
  'Este mazo ya se había publicado y después se eliminó. Si lo quieres de nuevo, publícalo otra vez.';

/** A deck holds up to 500 cards: Mis mazos says the first problems, the form marks all of them. */
const MAX_PROBLEMS = 2;
/** What the server said of each field ("Tarjeta 3: falta el reverso."), instead of its general message. */
function reasonOf(reason: string, fields: Record<string, string>) {
  const problems = [...new Set(Object.values(fields))];
  if (problems.length === 0) return reason;
  const others = problems.length - MAX_PROBLEMS;
  const more = others > 0 ? [others === 1 ? 'Hay 1 dato más por corregir.' : `Hay ${others} datos más por corregir.`] : [];
  return [...problems.slice(0, MAX_PROBLEMS), ...more].join(' ');
}

const findRow = (db: SyncDatabase, userId: number, draftId: string) =>
  db.getFirstAsync<Row>(`SELECT change_id, payload_json, rejected_reason FROM pending_change WHERE ${IS_DRAFT} AND record_id = ?`, [
    userId,
    draftId,
  ]);

/** What a screen is doing with a draft. The sync does not publish one that is being written. */
type Hold = 'writing' | 'publishing';
const holds = new Map<string, Hold>();
/** Skipped by a sync because it was being written. */
const skipped = new Set<string>();

/** `publishing`: the screen waits for the sync and shows the result itself. */
export function holdDraft(draftId: string, hold: Hold) {
  holds.set(draftId, hold);
  skipped.delete(draftId);
}
/** Returns whether a sync skipped it meanwhile. */
export function releaseDraft(draftId: string): boolean {
  holds.delete(draftId);
  return skipped.delete(draftId);
}

/** Queues it instead of the row `before`, in one transaction; call it inside runExclusive. */
async function replaceRow(db: SyncDatabase, before: Pick<Row, 'change_id'> | null, recordId: string, payload: Record<string, unknown>) {
  await db.execAsync('BEGIN;');
  try {
    if (before) await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [before.change_id]);
    await recordChange(db, 'deck', recordId, 'insert', payload);
    await db.execAsync('COMMIT;');
  } catch (err) {
    await db.execAsync('ROLLBACK;');
    throw err;
  }
}

/**
 * Saves the whole draft over the previous version; without `publish` it only stays on the phone. `rejected` puts back a
 * draft the server had not accepted.
 */
export const saveDraft = (
  db: SyncDatabase,
  { userId, institutionId }: DraftOwner,
  draftId: string,
  { deck, publish, rejected = null, newId }: Pick<Draft, 'deck' | 'publish'> & Partial<Pick<Draft, 'rejected'>> & { newId: () => string },
) =>
  runExclusive(db, async () => {
    const before = await findRow(db, userId, draftId);
    const payload: Payload = {
      author_id: userId,
      institution_id: institutionId,
      client_id: (before && (JSON.parse(before.payload_json) as Payload).client_id) ?? newId(),
      deck,
      publish,
      sent: false,
      ...(rejected && { fields: rejected.fields }),
    };
    await replaceRow(db, before, draftId, payload);
    if (rejected) {
      await db.runAsync(`UPDATE pending_change SET rejected_reason = ? WHERE ${IS_DRAFT} AND record_id = ?`, [rejected.reason, userId, draftId]);
    } else if (publish && holds.get(draftId) === 'writing') {
      skipped.add(draftId); // Closing its screen publishes it.
    }
  });

/** Null when it does not exist: it was published or deleted. The personal ones open whatever the institution is. */
export const readDraft = (db: SyncDatabase, { userId, institutionId }: DraftOwner, draftId: string): Promise<Draft | null> =>
  // In turn with the sync, which marks it as sent before sending it.
  runExclusive(db, async () => {
    const row = await findRow(db, userId, draftId);
    const saved = row && (JSON.parse(row.payload_json) as Payload);
    if (!saved || (saved.institution_id !== null && saved.institution_id !== institutionId)) return null;
    const { deck, publish, sent, fields = {} } = saved;
    return { deck, publish, sent, isPersonal: saved.institution_id === null, rejected: row.rejected_reason === null ? null : { reason: row.rejected_reason, fields } };
  });

export const deleteDraft = (db: SyncDatabase, userId: number, draftId: string) =>
  runExclusive(db, () => db.runAsync(`DELETE FROM pending_change WHERE ${IS_DRAFT} AND record_id = ?`, [userId, draftId]));

export type DraftSummary = {
  draftId: string;
  name: string;
  subjectName: string | null;
  /** It belongs to no institution, instead of not having its subject yet. */
  isPersonal: boolean;
  cardCount: number;
  /** Only for the person: it is saved, not published. */
  isPrivate: boolean;
  /** `queued` is published by the next sync with a connection; `sent` was sent and waits for the answer. */
  status: 'draft' | 'queued' | 'sent' | 'rejected';
  reason: string | null;
};

/** Drafts of the person in one institution and the personal ones, the latest first. */
export async function listDrafts(db: SyncDatabase, { userId, institutionId }: DraftOwner): Promise<DraftSummary[]> {
  const rows = await db.getAllAsync<Omit<DraftSummary, 'isPrivate' | 'isPersonal'> & { isPrivate: number; isPersonal: number; fields: string | null }>(
    `SELECT p.record_id AS draftId, json_extract(p.payload_json, '$.deck.name') AS name, s.name AS subjectName,
            json_array_length(p.payload_json, '$.deck.cards') AS cardCount, p.rejected_reason AS reason,
            json_extract(p.payload_json, '$.fields') AS fields,
            json_extract(p.payload_json, '$.deck.visibility') = 'private' AS isPrivate,
            json_extract(p.payload_json, '$.institution_id') IS NULL AS isPersonal,
            CASE WHEN p.rejected_reason IS NOT NULL THEN 'rejected' WHEN json_extract(p.payload_json, '$.sent') THEN 'sent'
                 WHEN json_extract(p.payload_json, '$.publish') THEN 'queued' ELSE 'draft' END AS status
       FROM pending_change p LEFT JOIN subject s ON s.subject_id = json_extract(p.payload_json, '$.deck.subjectId')
      WHERE ${IS_DRAFT} AND (json_extract(p.payload_json, '$.institution_id') = ? OR json_extract(p.payload_json, '$.institution_id') IS NULL)
      ORDER BY p.change_id DESC`,
    [userId, institutionId],
  );
  return rows.map(({ fields, isPrivate, isPersonal, ...draft }) => ({
    ...draft,
    isPersonal: Boolean(isPersonal),
    isPrivate: Boolean(isPrivate),
    reason: draft.reason && reasonOf(draft.reason, JSON.parse(fields ?? '{}')),
  }));
}

/** Drafts the person asked to publish and the server has not confirmed; the rejected ones wait for the person. */
export async function countDraftsToPublish(db: SyncDatabase, userId: number): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM pending_change WHERE ${IS_DRAFT} AND rejected_reason IS NULL AND json_extract(payload_json, '$.publish')`,
    [userId],
  );
  return row?.n ?? 0;
}

// Changes to a published deck that were not saved, in case the phone closes the app. The sync never sends them: Editar
// mazo shows them again. They have no `deck`, so they are not a draft.
const IS_EDIT = `table_name = 'deck' AND record_id = ? AND user_id = ? AND institution_id IS ?`;
const editKey = ({ userId, institutionId }: DraftOwner, deckId: number) => [`edit:${deckId}`, userId, institutionId];

export const saveEdit = (db: SyncDatabase, owner: DraftOwner, deckId: number, edit: object) =>
  runExclusive(db, async () => {
    const before = await db.getFirstAsync<Pick<Row, 'change_id'>>(`SELECT change_id FROM pending_change WHERE ${IS_EDIT}`, editKey(owner, deckId));
    await replaceRow(db, before, `edit:${deckId}`, { author_id: owner.userId, institution_id: owner.institutionId, edit });
  });

export const readEdit = <T>(db: SyncDatabase, owner: DraftOwner, deckId: number): Promise<T | null> =>
  runExclusive(db, async () => {
    const row = await db.getFirstAsync<Pick<Row, 'payload_json'>>(`SELECT payload_json FROM pending_change WHERE ${IS_EDIT}`, editKey(owner, deckId));
    return row && (JSON.parse(row.payload_json) as { edit: T }).edit;
  });

export const deleteEdit = (db: SyncDatabase, owner: DraftOwner, deckId: number) =>
  runExclusive(db, () => db.runAsync(`DELETE FROM pending_change WHERE ${IS_EDIT}`, editKey(owner, deckId)));

/**
 * Publishes the drafts of the signed-in person that are waiting. Returns the queued rows the server confirmed: they are
 * deleted when their decks are on the phone, so a deck is never missing from both places.
 */
export async function publishDrafts({ db, call, userId }: SyncDeps, outcome: SyncOutcome, notices: Set<string>): Promise<number[]> {
  const waiting = await db.getAllAsync<{ change_id: number; record_id: string }>(
    `SELECT change_id, record_id FROM pending_change
      WHERE ${IS_DRAFT} AND rejected_reason IS NULL AND json_extract(payload_json, '$.publish') ORDER BY change_id`,
    [userId],
  );
  const published: number[] = [];
  for (const { change_id: id, record_id: draftId } of waiting) {
    const update = (payload: Payload, reason: string | null = null) =>
      db.runAsync('UPDATE pending_change SET payload_json = ?, rejected_reason = ? WHERE change_id = ?', [JSON.stringify(payload), reason, id]);
    /** Null when it is no longer this one, or it is being written. */
    const take = (change?: (saved: Payload) => Payload) =>
      runExclusive(db, async () => {
        const row = await db.getFirstAsync<Row>('SELECT * FROM pending_change WHERE change_id = ?', [id]);
        if (!row) return null;
        const saved = JSON.parse(row.payload_json) as Payload;
        // A draft already sent cannot be opened, so nobody is changing it.
        if (holds.get(draftId) === 'writing' && !saved.sent) {
          skipped.add(draftId);
          return null;
        }
        if (change) await update(change(saved));
        return saved;
      });
    let payload = await take();
    if (!payload) continue;
    /** An earlier try had no answer: the server may have it. */
    let maybeSent = payload.sent;
    const send = async (cards: DraftCard[]) => {
      // The photos go first: until the deck itself is sent, the person can still open the draft and change it.
      const deck = { ...payload!.deck, cards: await uploadPhotos(call, { userId, institutionId: payload!.institution_id }, cards) };
      const taken = await take((saved) => ({ ...saved, deck, sent: true }));
      if (!taken) return false;
      payload = { ...taken, deck };
      const input = { ...deck, cards: deck.cards.map(({ photo: _, ...card }) => card), clientId: taken.client_id } as DeckInput & { clientId: string };
      await withDeadline(call((token) => decksApi.create(token, taken.institution_id, input), userId), PUBLISH_WAIT_MS);
      return true;
    };
    try {
      const done = await send(payload.deck.cards).catch((err) => {
        const { cards } = payload!.deck;
        if (!uploadExpired(err, cards)) throw err;
        maybeSent = false;
        return send(forgetUploads(cards));
      });
      if (!done) continue;
      outcome.sent += 1;
      published.push(id);
    } catch (err) {
      const answered = err instanceof ApiError && err.status > 0 && err.code !== 'UNKNOWN';
      if (!answered) throw err;
      const { status, code, fields } = err;
      const later = status === 401 || status === 429 || status >= 500;
      await runExclusive(db, () =>
        later
          ? // As it was: this failure does not tell whether an earlier try, whose answer was lost, was published.
            update({ ...payload!, sent: maybeSent })
          : update(
              { ...payload!, sent: false, fields, ...(code === 'CLIENT_ID_USED' && { client_id: null }) },
              code === 'CLIENT_ID_USED' ? SPENT_ID : err.message,
            ),
      );
      if (status === 401) throw err;
      outcome.result = 'partial';
      if (later) {
        outcome.retry = true;
        continue;
      }
      outcome.rejected += 1;
      if (holds.get(draftId) !== 'publishing') {
        const { name, visibility } = payload.deck;
        notices.add(`No se ${visibility === 'private' ? 'guardó' : 'publicó'} el mazo «${name}». Ábrelo en Mazos, en Mis mazos, para ver el motivo y corregirlo.`);
      }
    }
  }
  return published;
}
