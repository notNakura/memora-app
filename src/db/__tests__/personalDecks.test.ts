/**
 * @jest-environment node
 */
// Version 9 makes the table `deck` again (deck.subject_id admits null) on phones with real data, also when the application
// closes in the middle. Version 8 is the one of the last published application, and version 2 the oldest one kept.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { TO_VERSION_2, TO_VERSION_8 } from '../__fixtures__/oldPhones';
import { DATABASE_VERSION, migrateDbIfNeeded, type MigratableDatabase } from '../migrate';

const ALL_OF_IT = `PRAGMA foreign_keys = OFF;
INSERT INTO app_user (user_id, email) VALUES (3, 'luis.perez@gmail.com');
INSERT INTO institution (institution_id, name, type, join_code, status, created_by) VALUES (1, 'UNERG', 'university', 'UNERGK26', 'active', 1);
INSERT INTO area (area_id, institution_id, name) VALUES (1, 1, 'Sistemas');
INSERT INTO subject (subject_id, area_id, code, name) VALUES (1, 1, 'SI3', 'SI III');
INSERT INTO deck (deck_id, author_id, subject_id, source_deck_id, name, description, visibility, is_hidden, is_deleted, created_at, updated_at)
  VALUES (1, 2, 1, NULL, 'Modelo ER', 'Repaso', 'institution', 0, 0, '2026-10-01 08:00:00', '2026-10-02 09:00:00'),
         (7, 3, 1, 1, 'Mi copia', NULL, 'private', 1, 0, '2026-10-03 08:00:00', '2026-10-04 09:00:00');
INSERT INTO deck_assignment (deck_id, section_id) VALUES (1, 7);
INSERT INTO deck_subscription (student_id, deck_id, exam_date) VALUES (3, 1, '2026-12-30');
INSERT INTO deck_endorsement (deck_id, section_id, teacher_id, status, reviewed_at) VALUES (1, 7, 2, 'approved', '2026-10-05 08:00:00');
INSERT INTO card (card_id, deck_id, front, back, version) VALUES (10, 1, 'a', 'b', 3), (70, 7, 'c', 'd', 1);
INSERT INTO card_option (option_id, card_id, text, is_correct) VALUES (100, 10, 'b', 1);
INSERT INTO assessment (assessment_id, deck_id, section_id, title, type, status) VALUES (5, 1, 7, 'Unidad 1', 'teacher', 'published');
INSERT INTO card_state (student_id, card_id, status, stability, difficulty, due_at) VALUES (3, 10, 'mastered', 30, 5, '2027-01-01'), (3, 70, 'learning', 1, 6, NULL);
INSERT INTO review_log (review_id, student_id, card_id, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty, is_synced)
  VALUES ('r1', 3, 10, 'review', 3, 3, 4000, 30, 5, 0);
INSERT INTO streak (student_id, current_days, best_streak, last_activity_date) VALUES (3, 4, 9, '2026-12-28');
INSERT INTO sync_log (user_id, device, result) VALUES (3, 'Android', 'success');
INSERT INTO pending_change (table_name, record_id, operation, payload_json) VALUES
  ('review_log', 'r1', 'insert', '{"review_id":"r1","student_id":3,"card_id":10}'),
  ('deck', 'draft-1', 'insert', '{"author_id":3,"institution_id":1,"client_id":"c","deck":{"name":"Borrador","subjectId":1,"visibility":"private","cards":[]},"publish":false,"sent":false}');
PRAGMA foreign_keys = ON;`;

const adapter = (raw: DatabaseSync): MigratableDatabase => ({
  execAsync: async (source) => {
    raw.exec(source);
  },
  getFirstAsync: async <T,>(source: string) => (raw.prepare(source).get() as T) ?? null,
  getAllAsync: async <T,>(source: string) => raw.prepare(source).all() as T[],
});

const TABLES = ['app_user', 'institution', 'area', 'subject', 'deck_assignment', 'deck_subscription', 'deck_endorsement', 'card_option', 'card_state', 'streak'];
const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((row) => ({ ...row }));
/** Everything the person has, without the columns that later versions add or take away. */
const content = (raw: DatabaseSync) => ({
  ...Object.fromEntries(TABLES.map((table) => [table, rows(raw, `SELECT * FROM ${table}`)])),
  deck: rows(raw, `SELECT deck_id, author_id, subject_id, source_deck_id, name, description, visibility, is_hidden, is_deleted, created_at, updated_at
    FROM deck ORDER BY deck_id`),
  card: rows(raw, 'SELECT card_id, deck_id, front, back, version, is_active FROM card'),
  assessment: rows(raw, 'SELECT assessment_id, deck_id, title FROM assessment'),
  review_log: rows(raw, 'SELECT review_id, card_id, new_stability, is_synced FROM review_log'),
  pending_change: rows(raw, 'SELECT change_id, table_name, record_id, operation, payload_json FROM pending_change'),
});
const version = (raw: DatabaseSync) => (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
const personal = "PRAGMA foreign_keys = OFF; INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (90, 3, NULL, 'Inglés'); PRAGMA foreign_keys = ON;";

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'memora-db-'));
  file = join(folder, 'memora.db');
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

type Old = 2 | 8;
async function phoneOnVersion(old: Old) {
  const raw = new DatabaseSync(file);
  await migrateDbIfNeeded(adapter(raw));
  raw.exec(old === 2 ? TO_VERSION_2 : TO_VERSION_8);
  raw.exec(ALL_OF_IT);
  return raw;
}

it.each([2, 8] as const)('from version %i, with foreign keys on, it keeps decks, cards, progress, drafts and unsent changes', async (old) => {
  const raw = await phoneOnVersion(old);
  const before = content(raw);
  expect(() => raw.exec(personal)).toThrow(/NOT NULL/);

  await migrateDbIfNeeded(adapter(raw));

  expect(version(raw)).toBe(DATABASE_VERSION);
  expect(content(raw)).toEqual(before);
  expect(raw.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  raw.exec(personal);
  expect(() => raw.exec('UPDATE deck SET visibility = \'section\' WHERE deck_id = 90')).toThrow(/CHECK/);
  raw.close();
});

it('the new table is the one of a new phone, and the others still point to it', async () => {
  const raw = await phoneOnVersion(8);
  await migrateDbIfNeeded(adapter(raw));
  const fresh = new DatabaseSync(':memory:');
  await migrateDbIfNeeded(adapter(fresh));
  const shape = (db: DatabaseSync, table: string) => ({
    columns: rows(db, `PRAGMA table_info(${table})`).map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk })),
    keys: rows(db, `PRAGMA foreign_key_list(${table})`),
  });
  expect(shape(raw, 'deck')).toEqual(shape(fresh, 'deck'));
  for (const table of ['card', 'deck_assignment', 'deck_subscription', 'deck_endorsement', 'assessment']) {
    expect(shape(raw, table).keys).toEqual(shape(fresh, table).keys);
  }
  expect(rows(raw, "SELECT name FROM sqlite_master WHERE name LIKE '%deck_new%' OR sql LIKE '%deck_new%'")).toEqual([]);
  // The keys work: deleting a deck takes its assignment away.
  raw.exec("INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (91, 3, 1, 'x'); INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 91); DELETE FROM deck WHERE deck_id = 91");
  expect(rows(raw, 'SELECT deck_id FROM deck_subscription')).toEqual([{ deck_id: 1 }]);
  raw.close();
  fresh.close();
});

it.each([2, 8] as const)('closed at any point of the upgrade, the phone keeps version %i whole and the next start finishes it', async (old) => {
  const raw = await phoneOnVersion(old);
  const before = content(raw);
  raw.close();

  // The statements of the upgrade, one by one, to close the application after each of them.
  const statements: string[] = [];
  const probe = new DatabaseSync(file);
  await migrateDbIfNeeded({ ...adapter(probe), execAsync: async (source) => void statements.push(source) });
  probe.close();
  const upgrade = statements.find((source) => source.startsWith('BEGIN;'))!.split(/;\s*\n/).filter((s) => s.trim());
  expect(statements.indexOf('PRAGMA foreign_keys = OFF;')).toBeLessThan(statements.findIndex((s) => s.startsWith('BEGIN;')));
  expect(upgrade.length).toBeGreaterThan(5);
  expect(upgrade.at(-1)).toMatch(/^COMMIT/);

  for (let done = 1; done < upgrade.length; done++) {
    const closing = new DatabaseSync(file);
    closing.exec('PRAGMA foreign_keys = OFF');
    for (const statement of upgrade.slice(0, done)) closing.exec(statement);
    closing.close();
    const opened = new DatabaseSync(file);
    expect([done, version(opened)]).toEqual([done, old]);
    expect(content(opened)).toEqual(before);
    opened.close();
  }

  const again = new DatabaseSync(file);
  await migrateDbIfNeeded(adapter(again));
  expect(version(again)).toBe(DATABASE_VERSION);
  expect(content(again)).toEqual(before);
  again.close();
});

it('an upgrade that fails leaves the phone as it was, with foreign keys on and no transaction open', async () => {
  const raw = await phoneOnVersion(8);
  const before = content(raw);
  // A leftover with the name of the new table makes it fail halfway.
  raw.exec('CREATE TABLE deck_new (x INT)');
  await expect(migrateDbIfNeeded(adapter(raw))).rejects.toThrow(/deck_new/);
  expect(version(raw)).toBe(8);
  expect(content(raw)).toEqual(before);
  expect(raw.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  raw.exec('BEGIN; ROLLBACK; DROP TABLE deck_new');
  await migrateDbIfNeeded(adapter(raw));
  expect(content(raw)).toEqual(before);
  raw.close();
});
