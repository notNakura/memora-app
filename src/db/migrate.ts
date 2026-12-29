// Creates the local database from database/memora_sqlite.sql (see scripts/generate-assets.mjs).
// Uses PRAGMA user_version so the schema runs only once per device.
import { SQLITE_SCHEMA } from './schema.generated';

export const DATABASE_NAME = 'memora.db';
/**
 * 1: first schema (role table, role on app_user).
 * 2: multi-institution schema (roles live in membership). Version 1 only ever held development data,
 *    so it is dropped and created again instead of being converted.
 * 3: sync engine (docs/07_sincronizacion.md): pending_change.rejected_reason keeps the server's reason for a
 *    rejected change, sync_log.cursor keeps the server cursor of each successful pull.
 * 4: deck.author_name, sent by the pull because other people's app_user rows are not downloaded.
 * 5: pending_change.user_id and institution_id: several accounts can use the same phone.
 * 6: attempt.paused_at and started_here, which only the phone knows: a paused attempt stays paused when the application
 *    closes, and only the phone where an attempt started ends it when its time is over.
 * 7: card.image_id and image_zones, instead of image_url, which nothing ever wrote. The files are in services/cardImages.
 * 8: question.review_card_id, sent by the pull: the card a right answer of the diagnostic counts for. Every pull brings
 *    all the questions, so the next one fills it.
 * 10: attempt.marked_option_id, which only the phone knows: the option marked when the time runs out is the answer. And
 *    failed_question, sent by the pull when no attempt is left. (9 are the personal decks.)
 */
export const DATABASE_VERSION = 10;

/**
 * Whose is each change queued before version 5: what the change says, then its key, then the local record it belongs
 * to, then the only account that ever synced on this phone. The rest keep a null owner: kept, but never sent.
 * Changes the server rejected because another account sent them are queued again.
 */
const ASSIGN_OWNERS = `UPDATE pending_change SET user_id = COALESCE(json_extract(payload_json, '$.student_id'),
  json_extract(payload_json, '$.reporter_id'), json_extract(payload_json, '$.author_id')) WHERE json_valid(payload_json);
UPDATE pending_change SET user_id = CAST(record_id AS INTEGER)
 WHERE user_id IS NULL AND table_name IN ('card_state', 'streak', 'deck_subscription');
UPDATE pending_change SET user_id = COALESCE(
  (SELECT student_id FROM review_log WHERE review_id = record_id),
  (SELECT student_id FROM attempt WHERE attempt_id = substr(record_id, 1, instr(record_id || ':', ':') - 1)),
  (SELECT student_id FROM challenge WHERE challenge_id = substr(record_id, 1, instr(record_id || ':', ':') - 1)))
 WHERE user_id IS NULL AND table_name IN ('review_log', 'attempt', 'answer', 'challenge', 'challenge_card');
UPDATE pending_change SET user_id = (SELECT MIN(user_id) FROM sync_log)
 WHERE user_id IS NULL AND (SELECT COUNT(DISTINCT user_id) FROM sync_log) = 1;
UPDATE pending_change SET rejected_reason = NULL
 WHERE user_id IS NOT NULL AND rejected_reason = 'No puedes enviar datos de otra persona.';`;

/**
 * Changes that bring a phone from version 2 to DATABASE_VERSION, in order (key = version reached). memora_sqlite.sql
 * already includes them, so a new database never runs them.
 */
const UPGRADES: Record<number, string> = {
  3: `ALTER TABLE pending_change ADD COLUMN rejected_reason TEXT;
ALTER TABLE sync_log ADD COLUMN cursor TEXT;`,
  4: 'ALTER TABLE deck ADD COLUMN author_name TEXT;',
  5: `ALTER TABLE pending_change ADD COLUMN user_id INT;
ALTER TABLE pending_change ADD COLUMN institution_id INT;
${ASSIGN_OWNERS}`,
  6: `ALTER TABLE attempt ADD COLUMN paused_at TEXT;
ALTER TABLE attempt ADD COLUMN started_here INTEGER NOT NULL DEFAULT 0;`,
  7: `ALTER TABLE card DROP COLUMN image_url;
ALTER TABLE card ADD COLUMN image_id TEXT;
ALTER TABLE card ADD COLUMN image_zones TEXT;`,
  8: 'ALTER TABLE question ADD COLUMN review_card_id INT;',
  10: `ALTER TABLE attempt ADD COLUMN marked_option_id INT;
CREATE TABLE failed_question (
    attempt_id          TEXT      NOT NULL REFERENCES attempt(attempt_id) ON DELETE CASCADE,
    question_id         INT       NOT NULL REFERENCES question(question_id) ON DELETE CASCADE,
    selected_option_id  INT,
    PRIMARY KEY (attempt_id, question_id)
);`,
};

/** Minimal surface shared by expo-sqlite's SQLiteDatabase and test doubles. */
export interface MigratableDatabase {
  execAsync(source: string): Promise<void>;
  getFirstAsync<T>(source: string): Promise<T | null>;
  getAllAsync<T>(source: string): Promise<T[]>;
}

async function dropAllTables(db: MigratableDatabase) {
  const tables = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  );
  // Foreign keys cannot be switched inside a transaction; turn them off so the drop order does not matter.
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  await db.execAsync(`BEGIN;\n${tables.map((t) => `DROP TABLE IF EXISTS "${t.name}";`).join('\n')}\nCOMMIT;`);
  await db.execAsync('PRAGMA foreign_keys = ON;');
}

export async function migrateDbIfNeeded(db: MigratableDatabase): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentVersion = row?.user_version ?? 0;
  if (currentVersion >= DATABASE_VERSION) return;

  if (currentVersion === 1) await dropAllTables(db);

  // Version 2 is the first schema upgraded in place; older or empty databases get the current schema at once.
  const inPlace = currentVersion >= 2;
  const steps = Object.keys(UPGRADES)
    .map(Number)
    .filter((v) => v > currentVersion)
    .sort((a, b) => a - b)
    .map((v) => UPGRADES[v]);
  // The version is saved inside the same transaction, so an app closed mid-upgrade never leaves new
  // columns with the old version (which made every later start fail with "duplicate column").
  await db.execAsync(
    `BEGIN;\n${inPlace ? steps.join('\n') : SQLITE_SCHEMA}\nPRAGMA user_version = ${DATABASE_VERSION};\nCOMMIT;`,
  );
}
