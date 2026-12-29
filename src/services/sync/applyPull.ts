// Writes a pull into the local replica and applies "Suspensión o retiro" (docs/07_sincronizacion.md).
import type { PullResponse, SyncRow } from '../api/sync';
import { localDay } from '../review/dates';
import { mergeStreaks, type StreakRow, withoutFuture } from '../review/streakRules';
import { type SyncDatabase, tableColumns, toBindValue, withForeignKeysOff } from './database';
import { OF_SENT_ATTEMPT } from './pending';
import { institutionOfChange } from './recordChange';
import { discardAttempt, settleRefusedDiagnostics } from './refusedAttempts';
import { LOCAL_COLUMNS, NEVER_ON_PHONE, PRIMARY_KEYS, recordIdOf, SNAPSHOT_TABLES } from './tables';

// ?1 is the institution and ?2 the account that syncs; children are deleted before the parents they hang from. Personal
// rows go only for that account: another one on this phone may still have to send its own.
const AREAS = 'SELECT area_id FROM area WHERE institution_id = ?1';
const SUBJECTS = `SELECT subject_id FROM subject WHERE area_id IN (${AREAS})`;
const DECKS = `SELECT deck_id FROM deck WHERE subject_id IN (${SUBJECTS})`;
const CARDS = `SELECT card_id FROM card WHERE deck_id IN (${DECKS})`;
const SECTIONS = `SELECT section_id FROM section WHERE subject_id IN (${SUBJECTS})`;
const ASSESSMENTS = `SELECT assessment_id FROM assessment WHERE deck_id IN (${DECKS}) OR section_id IN (${SECTIONS})`;
const ATTEMPTS = `SELECT attempt_id FROM attempt WHERE student_id = ?2 AND assessment_id IN (${ASSESSMENTS})`;
const PURGE = [
  `DELETE FROM answer WHERE attempt_id IN (${ATTEMPTS})`,
  `DELETE FROM failed_question WHERE attempt_id IN (${ATTEMPTS})`,
  `DELETE FROM plan_card WHERE plan_id IN (SELECT plan_id FROM reinforcement_plan WHERE attempt_id IN (${ATTEMPTS}))`,
  `DELETE FROM reinforcement_plan WHERE attempt_id IN (${ATTEMPTS})`,
  `DELETE FROM review_log WHERE student_id = ?2 AND (attempt_id IN (${ATTEMPTS}) OR card_id IN (${CARDS}))`,
  `DELETE FROM attempt WHERE student_id = ?2 AND assessment_id IN (${ASSESSMENTS})`,
  `DELETE FROM question WHERE assessment_id IN (${ASSESSMENTS})`,
  `DELETE FROM assessment_exception WHERE assessment_id IN (${ASSESSMENTS})`,
  `DELETE FROM assessment WHERE assessment_id IN (${ASSESSMENTS})`,
  `DELETE FROM card_state WHERE student_id = ?2 AND card_id IN (${CARDS})`,
  `DELETE FROM challenge_card WHERE card_id IN (${CARDS}) AND challenge_id IN (SELECT challenge_id FROM challenge WHERE student_id = ?2)`,
  `DELETE FROM error_report WHERE reporter_id = ?2 AND card_id IN (${CARDS})`,
  `DELETE FROM plan_card WHERE card_id IN (${CARDS})`,
  `DELETE FROM card_option WHERE card_id IN (${CARDS})`,
  `DELETE FROM card WHERE deck_id IN (${DECKS})`,
  `DELETE FROM deck_subscription WHERE student_id = ?2 AND deck_id IN (${DECKS})`,
  `DELETE FROM deck_endorsement WHERE deck_id IN (${DECKS}) OR section_id IN (${SECTIONS})`,
  `DELETE FROM deck_assignment WHERE deck_id IN (${DECKS}) OR section_id IN (${SECTIONS})`,
  `DELETE FROM deck WHERE subject_id IN (${SUBJECTS})`,
  `DELETE FROM unit_unlock WHERE unit_id IN (SELECT unit_id FROM unit WHERE subject_id IN (${SUBJECTS}))`,
  `DELETE FROM enrollment WHERE section_id IN (${SECTIONS})`,
  `DELETE FROM section WHERE subject_id IN (${SUBJECTS})`,
  `DELETE FROM unit WHERE subject_id IN (${SUBJECTS})`,
  `DELETE FROM subject WHERE area_id IN (${AREAS})`,
  'DELETE FROM academic_term WHERE institution_id = ?1',
  'DELETE FROM membership WHERE institution_id = ?1',
  'DELETE FROM area WHERE institution_id = ?1',
  'DELETE FROM institution WHERE institution_id = ?1',
];

async function purgeInstitution(db: SyncDatabase, institutionId: number, userId: number) {
  for (const sql of PURGE) {
    await db.runAsync(sql, sql.includes('?2') ? [institutionId, userId] : [institutionId]);
  }
}

/** The attempt of this phone that another phone presented first: the server keeps only that one. Returns what to tell. */
async function replacedAttempt(db: SyncDatabase, row: SyncRow): Promise<string | null> {
  const own = await db.getFirstAsync<{ attempt_id: string; title: string | null; type: string | null }>(
    `SELECT t.attempt_id, a.title, a.type FROM attempt t LEFT JOIN assessment a ON a.assessment_id = t.assessment_id
      WHERE t.assessment_id = ? AND t.student_id = ? AND t.attempt_number = ? AND t.attempt_id <> ?`,
    [row.assessment_id, row.student_id, row.attempt_number, row.attempt_id].map(toBindValue),
  );
  if (!own) return null;
  await discardAttempt(db, own.attempt_id);
  // There is nothing to end anywhere: the deck is studied with what the other phone sent.
  if (own.type === 'diagnostic') return null;
  return notices.attemptReplaced(own.title ?? 'una evaluación', row.finished_at !== null);
}

/**
 * The attempt its teacher voided, when it is on this phone. With it goes the second one this phone started after it, unless
 * the server has it (`kept`, the attempts of this download): it accepts one started after the end of the new attempt.
 */
async function voidAttempt(db: SyncDatabase, attemptId: unknown, userId: number, kept: ReadonlySet<unknown>): Promise<string | null> {
  const own = await db.getFirstAsync<{ assessment_id: number; attempt_number: number; title: string | null }>(
    `SELECT t.assessment_id, t.attempt_number, a.title FROM attempt t LEFT JOIN assessment a ON a.assessment_id = t.assessment_id
      WHERE t.attempt_id = ? AND t.student_id = ?`,
    [toBindValue(attemptId), userId],
  );
  if (!own) return null;
  const gone = await db.getAllAsync<{ attempt_id: string }>(
    `SELECT attempt_id FROM attempt
      WHERE attempt_id = ? OR (assessment_id = ? AND student_id = ? AND attempt_number > ? AND started_here = 1)`,
    [toBindValue(attemptId), own.assessment_id, userId, own.attempt_number],
  );
  for (const { attempt_id: id } of gone) if (!kept.has(id)) await discardAttempt(db, id);
  return notices.attemptVoided(own.title ?? 'una evaluación');
}

const changesText = (n: number) => (n === 1 ? '1 cambio sin enviar' : `${n} cambios sin enviar`);

export const notices = {
  suspended: (name: string, discarded: number) =>
    `${name} está suspendida: puedes consultar sus datos, pero no hacer cambios.` +
    (discarded ? ` Descartamos ${changesText(discarded)}.` : ''),
  removed: (name: string, discarded: number) =>
    `Ya no perteneces a ${name}. Borramos sus datos de este teléfono` +
    (discarded ? ` y descartamos ${changesText(discarded)}.` : '.'),
  attemptReplaced: (title: string, isFinished: boolean) =>
    `Ya habías empezado ${title} en otro teléfono. Vale ese intento, no el de este teléfono.${isFinished ? '' : ' Termínala allí.'}`,
  attemptVoided: (title: string) =>
    `Se anuló tu intento de ${title} y se descartaron sus respuestas. Tus repasos siguen guardados. Mira en Evaluar si puedes presentarla otra vez.`,
};

async function upsert(db: SyncDatabase, table: string, row: SyncRow) {
  const columns = await tableColumns(db, table);
  const keys = PRIMARY_KEYS[table];
  const names = Object.keys(row).filter((c) => columns.has(c));
  const keep = LOCAL_COLUMNS[table] ?? [];
  const updates = names.filter((c) => !keys.includes(c) && !keep.includes(c)).map((c) => `${c} = excluded.${c}`);
  await db.runAsync(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})
     ON CONFLICT(${keys.join(', ')}) DO ${updates.length ? `UPDATE SET ${updates.join(', ')}` : 'NOTHING'}`,
    names.map((c) => toBindValue(row[c])),
  );
}

/** Deletes local rows of a snapshot table that the server no longer sends, unless it has not heard of them yet. */
async function dropMissing(db: SyncDatabase, table: string, rows: SyncRow[], stillPending: ReadonlySet<string>, alsoKeep?: ReadonlySet<string>) {
  const keys = PRIMARY_KEYS[table];
  const keep = new Set(rows.map((r) => recordIdOf(table, r)));
  const local = await db.getAllAsync<SyncRow>(`SELECT ${keys.join(', ')} FROM ${table}`, []);
  for (const row of local) {
    const id = recordIdOf(table, row);
    if (keep.has(id) || alsoKeep?.has(id) || stillPending.has(`${table}|${id}`)) continue;
    await db.runAsync(
      `DELETE FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`,
      keys.map((k) => toBindValue(row[k])),
    );
  }
}

/**
 * The server settles the streak with the reviews of every phone, so its row is the good one (a freeze it gave back
 * included). Only what this phone has not sent yet is joined to it, and queued when the result differs.
 */
async function applyStreak(db: SyncDatabase, server: StreakRow) {
  const unsent = await db.getFirstAsync<StreakRow>(
    `SELECT * FROM streak WHERE student_id = ?
        AND EXISTS (SELECT 1 FROM pending_change WHERE table_name = 'streak' AND record_id = ?)`,
    [server.student_id, String(server.student_id)],
  );
  const merged = unsent ? mergeStreaks(withoutFuture(unsent, localDay(new Date())), server) : server;
  await upsert(db, 'streak', merged);
  await db.runAsync("DELETE FROM pending_change WHERE table_name = 'streak' AND record_id = ?", [String(server.student_id)]);
  if ((Object.keys(merged) as (keyof StreakRow)[]).every((c) => merged[c] === server[c])) return;
  await db.runAsync(
    "INSERT INTO pending_change (table_name, record_id, operation, payload_json, user_id) VALUES ('streak', ?, 'insert', ?, ?)",
    [String(server.student_id), JSON.stringify(merged), server.student_id],
  );
}

/** A notice that holds only while the institution is suspended, or while the person is out of it. */
export type AccessNotice = { message: string; kind: 'suspended' | 'removed'; institutionId: number };
/** What the server says of the institutions of the person: in which ones they are active. */
export type Access = { joined: readonly number[] };

/** The notice of each suspended institution of the person, from what the phone has: the ones the server sends them (memora-api, pull). */
export async function suspendedNotices(db: SyncDatabase, userId: number): Promise<AccessNotice[]> {
  const rows = await db.getAllAsync<{ institution_id: number; name: string }>(
    `SELECT institution_id, name FROM institution i WHERE status = 'suspended' AND EXISTS (
       SELECT 1 FROM membership m WHERE m.institution_id = i.institution_id AND m.user_id = ? AND m.status IN ('active', 'pending', 'invited'))
      ORDER BY name`, [userId],
  );
  return rows.map(({ institution_id: institutionId, name }) => ({ message: notices.suspended(name, 0), kind: 'suspended', institutionId }));
}

type PendingRow = { change_id: number; table_name: string; record_id: string; operation: string; payload_json: string; institution_id: number | null; of_sent_attempt: number };

/** Applies what the server sent to `userId`. What other accounts of this phone have not sent is not touched. */
export async function applyPull(
  db: SyncDatabase,
  pull: PullResponse,
  userId: number,
): Promise<{ received: number; notices: string[]; accessNotices: AccessNotice[]; access: Access; voidedAttempts: string[] }> {
  const tables = pull.tables ?? {};
  const before = new Map(
    (await db.getAllAsync<{ institution_id: number; name: string; status: string }>(
      'SELECT institution_id, name, status FROM institution', [],
    )).map((i) => [i.institution_id, i]),
  );

  // Removed: some membership came back removed and none is still active in that institution.
  const memberships = (tables.membership ?? []) as { institution_id: number; status: string }[];
  const removed = new Set(
    memberships
      .filter((m) => m.status === 'removed')
      .map((m) => m.institution_id)
      .filter((id) => !memberships.some((m) => m.institution_id === id && m.status === 'active')),
  );
  const institutions = (tables.institution ?? []) as { institution_id: number; name: string; status: string }[];
  const suspended = institutions.filter((i) => i.status === 'suspended');
  const access: Access = {
    joined: memberships.filter((m) => m.status === 'active').map((m) => m.institution_id),
  };
  const affected = new Set([...removed, ...suspended.map((i) => i.institution_id)]);

  return withForeignKeysOff(db, async () => {
    // Pending changes of removed or suspended institutions are discarded (mapped before their data goes).
    const discarded = new Map<number, number>();
    if (affected.size) {
      const pending = await db.getAllAsync<PendingRow>(
        `SELECT p.change_id, p.table_name, p.record_id, p.operation, p.payload_json, p.institution_id, ${OF_SENT_ATTEMPT} AS of_sent_attempt
           FROM pending_change p WHERE p.user_id = ?`, [userId],
      );
      const neverStarted: string[] = [];
      for (const p of pending) {
        const inst = p.institution_id ?? await institutionOfChange(db, p.table_name, p.record_id, JSON.parse(p.payload_json));
        if (inst === null || !affected.has(inst)) continue;
        // Answered while the suspension was on its way: the server has the attempt and gets the rest when it comes back.
        if (p.of_sent_attempt && !removed.has(inst)) continue;
        await db.runAsync('DELETE FROM pending_change WHERE change_id = ?', [p.change_id]);
        discarded.set(inst, (discarded.get(inst) ?? 0) + 1);
        if (p.table_name === 'attempt' && p.operation === 'insert') neverStarted.push(p.record_id);
      }
      // Without its start, the server will never know these attempts: they can start again.
      for (const id of neverStarted) await discardAttempt(db, id);
    }
    const result: string[] = [];
    const accessNotices: AccessNotice[] = [];
    const tell = (notice: AccessNotice) => {
      accessNotices.push(notice);
      result.push(notice.message);
    };
    for (const id of removed) {
      await purgeInstitution(db, id, userId);
      const local = before.get(id);
      // Its name is no longer here when another account used the phone since.
      if (local || discarded.has(id)) {
        const message = notices.removed(local?.name ?? 'una de tus instituciones', discarded.get(id) ?? 0);
        tell({ message, kind: 'removed', institutionId: id });
      }
    }
    for (const inst of suspended) {
      // Another account may have downloaded the suspension first: this one still hears what it lost.
      if (before.get(inst.institution_id)?.status !== 'suspended' || discarded.has(inst.institution_id)) {
        const message = notices.suspended(inst.name, discarded.get(inst.institution_id) ?? 0);
        tell({ message, kind: 'suspended', institutionId: inst.institution_id });
      }
    }

    // Not a table of the phone, and always before `attempt`: the new attempt may take the place of the voided one. The server
    // sends it every time, but only the first one finds the attempt here.
    const voidedAttempts: string[] = [];
    const kept = new Set((tables.attempt ?? []).map((row) => row.attempt_id));
    for (const { attempt_id: id } of tables.voided_attempt ?? []) {
      const voided = await voidAttempt(db, id, userId, kept);
      if (voided === null) continue;
      voidedAttempts.push(String(id));
      result.push(voided);
    }

    await settleRefusedDiagnostics(db, userId);

    // Upload tables the server also returns are merged, except records the phone still has to send (of any account).
    const stillPending = new Set(
      (await db.getAllAsync<{ table_name: string; record_id: string }>('SELECT table_name, record_id FROM pending_change', [])).map(
        (p) => `${p.table_name}|${p.record_id}`,
      ),
    );
    // The server no longer sends the diagnostic it refused, which tells which deck does not offer another one.
    const presented = await db.getAllAsync<{ id: number }>(
      `SELECT assessment_id AS id FROM assessment a
        WHERE type = 'diagnostic' AND EXISTS (SELECT 1 FROM attempt t WHERE t.assessment_id = a.assessment_id)`, [],
    );
    for (const { id } of presented) stillPending.add(`assessment|${id}`);
    // Nor what a diagnostic waiting to be sent asked, also when it is of another account: if the server refuses it, these say
    // which cards are new again (settleRefusedDiagnostics).
    const unsentQuestions = await db.getAllAsync<{ id: number }>(
      `SELECT q.question_id AS id FROM question q JOIN assessment a ON a.assessment_id = q.assessment_id AND a.type = 'diagnostic'
        WHERE EXISTS (SELECT 1 FROM attempt t JOIN pending_change p ON p.table_name IN ('attempt', 'answer')
          AND substr(p.record_id, 1, length(t.attempt_id)) = t.attempt_id WHERE t.assessment_id = a.assessment_id)`, [],
    );
    const unsent = new Set(unsentQuestions.map(({ id }) => String(id)));
    let received = 0;
    for (const [table, rows] of Object.entries(tables)) {
      if (!PRIMARY_KEYS[table] || (NEVER_ON_PHONE as readonly string[]).includes(table)) continue;
      received += rows.length;
      for (const row of rows) {
        if (table === 'streak') {
          await applyStreak(db, row as StreakRow);
          continue;
        }
        if (stillPending.has(`${table}|${recordIdOf(table, row)}`)) continue;
        // The removed membership itself is not kept either: nothing of that institution stays on the phone.
        if (removed.has(row.institution_id as number)) continue;
        const replaced = table === 'attempt' ? await replacedAttempt(db, row) : null;
        if (replaced) result.push(replaced);
        await upsert(db, table, row);
      }
      if (SNAPSHOT_TABLES.has(table)) await dropMissing(db, table, rows, stillPending, table === 'question' ? unsent : undefined);
    }
    return { received, notices: result, accessNotices, access, voidedAttempts };
  });
}
