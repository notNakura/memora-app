// Decks written on the phone and not published yet (docs/07_sincronizacion.md, "Borradores de mazos"). Each one is a row
// of pending_change with the whole deck; the sync publishes the ones the person asked to publish.
import { ApiError } from '../api/client';
import { type DeckInput, decksApi, withDeadline } from '../api/decks';
import { runExclusive, type SyncDatabase } from './database';
import { recordChange } from './recordChange';
import type { SyncDeps, SyncOutcome } from './syncNow';

export type DraftDeck = Omit<DeckInput, 'subjectId'> & { subjectId: number | null };
export type DraftOwner = { userId: number; institutionId: number };

type Payload = {
  author_id: number;
  /** Told by the draft itself: its subject may be missing, or not on the phone while another account uses it. */
  institution_id: number;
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

export type Draft = Pick<Payload, 'deck' | 'publish' | 'sent'> & { rejected: { reason: string; fields: Record<string, string> } | null };

// The clientId of an unconfirmed copy is kept in the same table (features/decks/deckDetail.ts), without a deck.
const IS_DRAFT = `table_name = 'deck' AND json_extract(payload_json, '$.deck') IS NOT NULL AND json_extract(payload_json, '$.author_id') = ?`;

/** A slow phone connection may need this long to send 500 cards. */
const PUBLISH_WAIT_MS = 60_000;
export const SPENT_ID =
  'Este mazo ya se había publicado y después se eliminó. Si lo quieres de nuevo, publícalo otra vez.';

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

/** Saves the whole draft over the previous version; without `publish` it only stays on the phone. */
export const saveDraft = (
  db: SyncDatabase,
  { userId, institutionId }: DraftOwner,
  draftId: string,
  { deck, publish, newId }: { deck: DraftDeck; publish: boolean; newId: () => string },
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
    };
    await db.execAsync('BEGIN;');
    try {
      if (before) await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [before.change_id]);
      await recordChange(db, 'deck', draftId, 'insert', payload);
      await db.execAsync('COMMIT;');
    } catch (err) {
      await db.execAsync('ROLLBACK;');
      throw err;
    }
  });

/** Null when it does not exist: it was published or deleted. */
export const readDraft = (db: SyncDatabase, { userId, institutionId }: DraftOwner, draftId: string): Promise<Draft | null> =>
  // In turn with the sync, which marks it as sent before sending it.
  runExclusive(db, async () => {
    const row = await findRow(db, userId, draftId);
    const saved = row && (JSON.parse(row.payload_json) as Payload);
    if (!saved || saved.institution_id !== institutionId) return null;
    const { deck, publish, sent, fields = {} } = saved;
    return { deck, publish, sent, rejected: row.rejected_reason === null ? null : { reason: row.rejected_reason, fields } };
  });

export const deleteDraft = (db: SyncDatabase, userId: number, draftId: string) =>
  runExclusive(db, () => db.runAsync(`DELETE FROM pending_change WHERE ${IS_DRAFT} AND record_id = ?`, [userId, draftId]));

export type DraftSummary = {
  draftId: string;
  name: string;
  subjectName: string | null;
  cardCount: number;
  /** `queued` is published by the next sync with a connection; `sent` was sent and waits for the answer. */
  status: 'draft' | 'queued' | 'sent' | 'rejected';
  reason: string | null;
};

/** Drafts of the person in one institution, the latest first. */
export function listDrafts(db: SyncDatabase, { userId, institutionId }: DraftOwner): Promise<DraftSummary[]> {
  return db.getAllAsync<DraftSummary>(
    `SELECT p.record_id AS draftId, json_extract(p.payload_json, '$.deck.name') AS name, s.name AS subjectName,
            json_array_length(p.payload_json, '$.deck.cards') AS cardCount, p.rejected_reason AS reason,
            CASE WHEN p.rejected_reason IS NOT NULL THEN 'rejected' WHEN json_extract(p.payload_json, '$.sent') THEN 'sent'
                 WHEN json_extract(p.payload_json, '$.publish') THEN 'queued' ELSE 'draft' END AS status
       FROM pending_change p LEFT JOIN subject s ON s.subject_id = json_extract(p.payload_json, '$.deck.subjectId')
      WHERE ${IS_DRAFT} AND json_extract(p.payload_json, '$.institution_id') = ? ORDER BY p.change_id DESC`,
    [userId, institutionId],
  );
}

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
    const payload = await runExclusive(db, async () => {
      const row = await db.getFirstAsync<Row>('SELECT * FROM pending_change WHERE change_id = ?', [id]);
      if (!row) return null;
      const saved = JSON.parse(row.payload_json) as Payload;
      // A draft already sent cannot be opened, so nobody is changing it.
      if (holds.get(draftId) === 'writing' && !saved.sent) {
        skipped.add(draftId);
        return null;
      }
      await update({ ...saved, sent: true });
      return saved;
    });
    if (!payload) continue;
    try {
      const input = { ...payload.deck, clientId: payload.client_id } as DeckInput & { clientId: string };
      await withDeadline(call((token) => decksApi.create(token, payload.institution_id, input)), PUBLISH_WAIT_MS);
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
            update(payload)
          : update(
              { ...payload, sent: false, fields, ...(code === 'CLIENT_ID_USED' && { client_id: null }) },
              code === 'CLIENT_ID_USED' ? SPENT_ID : err.message,
            ),
      );
      if (status === 401) throw err;
      outcome.result = 'partial';
      if (later) continue;
      outcome.rejected += 1;
      if (holds.get(draftId) !== 'publishing') {
        notices.add(`No se publicó el mazo «${payload.deck.name}». Ábrelo en Mazos, en Míos, para ver el motivo y corregirlo.`);
      }
    }
  }
  return published;
}
