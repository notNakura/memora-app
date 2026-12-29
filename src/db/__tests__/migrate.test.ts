/**
 * @jest-environment node
 */
// Runs the real schema against Node's built-in SQLite to prove the script is valid for SQLite.
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_VERSION, migrateDbIfNeeded, type MigratableDatabase } from '../migrate';

function openTestDb() {
  const raw = new DatabaseSync(':memory:');
  const db: MigratableDatabase = {
    execAsync: async (source) => {
      raw.exec(source);
    },
    getFirstAsync: async <T,>(source: string) => (raw.prepare(source).get() as T) ?? null,
    getAllAsync: async <T,>(source: string) => raw.prepare(source).all() as T[],
  };
  return { raw, db };
}

const tableNames = (raw: DatabaseSync) =>
  (raw
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[]).map((r) => r.name);

/** Undoes the upgrades, to test them on a phone that still has the old columns. */
const TO_VERSION_9 = 'DROP TABLE failed_question; ALTER TABLE attempt DROP COLUMN marked_option_id; PRAGMA user_version = 9;';
const TO_VERSION_7 = `${TO_VERSION_9} ALTER TABLE question DROP COLUMN review_card_id; PRAGMA user_version = 7;`;
const TO_VERSION_6 = `${TO_VERSION_7} ALTER TABLE card DROP COLUMN image_id; ALTER TABLE card DROP COLUMN image_zones;
ALTER TABLE card ADD COLUMN image_url VARCHAR(255); PRAGMA user_version = 6;`;
const TO_VERSION_5 = `${TO_VERSION_6} ALTER TABLE attempt DROP COLUMN paused_at; ALTER TABLE attempt DROP COLUMN started_here;
PRAGMA user_version = 5;`;
const TO_VERSION_4 = `${TO_VERSION_5} ALTER TABLE pending_change DROP COLUMN user_id; ALTER TABLE pending_change DROP COLUMN institution_id;
PRAGMA user_version = 4;`;
const TO_VERSION_3 = `${TO_VERSION_4} ALTER TABLE deck DROP COLUMN author_name; PRAGMA user_version = 3;`;
const TO_VERSION_2 = `${TO_VERSION_3}
ALTER TABLE pending_change DROP COLUMN rejected_reason; ALTER TABLE sync_log DROP COLUMN cursor;`;

const insertUser = "INSERT INTO app_user (email) VALUES ('luis.perez@gmail.com')";

describe('migrateDbIfNeeded', () => {
  it('creates every table of database/memora_sqlite.sql, without a role table', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);

    const tables = tableNames(raw);
    expect(tables).toHaveLength(35);
    expect(tables).toEqual(expect.arrayContaining(['app_user', 'membership', 'card_state', 'pending_change', 'sync_log']));
    expect(tables).not.toContain('role');
    expect(DATABASE_VERSION).toBe(10);
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
  });

  it('adds the sync columns: pending_change.rejected_reason and sync_log.cursor', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    const columns = (table: string) =>
      (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    expect(columns('pending_change')).toContain('rejected_reason');
    expect(columns('sync_log')).toContain('cursor');
  });

  it('upgrades a version-2 database in place, keeping its data', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    // Simulate a phone still on version 2: no sync columns yet.
    raw.exec(TO_VERSION_2);
    raw.exec('PRAGMA user_version = 2');
    raw.exec(insertUser);

    await migrateDbIfNeeded(db);

    expect(raw.prepare('SELECT COUNT(*) AS n FROM app_user').get()).toEqual({ n: 1 });
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
    raw.exec("INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason) VALUES ('streak', '1', 'update', '{}', 'x')");
  });

  it('upgrades a version-3 phone to store the author, keeping its decks, progress and pending changes', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(TO_VERSION_3);
    raw.exec(`PRAGMA foreign_keys = OFF;
      INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (1, 2, 1, 'Modelo ER');
      INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (3, 10, 'mastered', 30, 5);
      INSERT INTO sync_log (user_id, device, result, cursor) VALUES (3, 'Android', 'success', 'c1');
      INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason)
        VALUES ('review_log', 'r1', 'insert', '{"review_id":"r1"}', NULL), ('review_log', 'r2', 'insert', '{}', 'motivo');`);

    await migrateDbIfNeeded(db);

    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
    expect(raw.prepare('SELECT name, author_name FROM deck').all()).toEqual([{ name: 'Modelo ER', author_name: null }]);
    expect(raw.prepare('SELECT status FROM card_state').all()).toEqual([{ status: 'mastered' }]);
    expect(raw.prepare('SELECT cursor FROM sync_log').all()).toEqual([{ cursor: 'c1' }]);
    expect(raw.prepare('SELECT record_id, payload_json, rejected_reason FROM pending_change').all()).toEqual([
      { record_id: 'r1', payload_json: '{"review_id":"r1"}', rejected_reason: null },
      { record_id: 'r2', payload_json: '{}', rejected_reason: 'motivo' },
    ]);
  });

  const queue = (raw: DatabaseSync) =>
    raw.prepare('SELECT record_id, user_id, rejected_reason FROM pending_change ORDER BY change_id').all().map((r) => ({ ...r }));
  const change = (table: string, id: string, payload: string, reason: string | null = null) =>
    `INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason)
       VALUES ('${table}', '${id}', 'insert', '${payload}', ${reason ? `'${reason}'` : 'NULL'});`;

  it('upgrades a version-4 phone of two accounts: each pending change gets its owner and none is lost', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(TO_VERSION_4);
    raw.exec(`PRAGMA foreign_keys = OFF;
      INSERT INTO sync_log (user_id, device, result) VALUES (3, 'Android', 'success'), (4, 'Android', 'success');
      INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('a1', 1, 4, '2026-11-20');
      INSERT INTO challenge (challenge_id, student_id, started_at, time_per_question_sec) VALUES ('c1', 3, '2026-11-20', 20);
      ${change('review_log', 'r1', '{"review_id":"r1","student_id":3}', 'No puedes enviar datos de otra persona.')}
      ${change('review_log', 'r2', '{"review_id":"r2","student_id":4}', 'La institución está suspendida: no acepta cambios.')}
      ${change('error_report', '1', '{"reporter_id":4}')}
      ${change('deck', 'draft', '{"author_id":3}')}
      ${change('card_state', '4:10', '{"card_id":10}')}
      ${change('answer', 'a1:7', '{"attempt_id":"a1","question_id":7}')}
      ${change('challenge_card', 'c1:10', '{"challenge_id":"c1"}')}
      ${change('review_log', 'lost', 'no es JSON')}`);

    await migrateDbIfNeeded(db);

    expect(queue(raw)).toEqual([
      { record_id: 'r1', user_id: 3, rejected_reason: null }, // rejected only because the other account sent it
      { record_id: 'r2', user_id: 4, rejected_reason: 'La institución está suspendida: no acepta cambios.' },
      { record_id: '1', user_id: 4, rejected_reason: null },
      { record_id: 'draft', user_id: 3, rejected_reason: null },
      { record_id: '4:10', user_id: 4, rejected_reason: null },
      { record_id: 'a1:7', user_id: 4, rejected_reason: null },
      { record_id: 'c1:10', user_id: 3, rejected_reason: null },
      { record_id: 'lost', user_id: null, rejected_reason: null },
    ]);
  });

  it('upgrades a version-5 phone keeping its attempts, which it did not start', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(`${TO_VERSION_5} PRAGMA foreign_keys = OFF;
      INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('a1', 1, 4, '2026-11-20')`);
    await migrateDbIfNeeded(db);
    expect({ ...raw.prepare('SELECT attempt_id, paused_at, started_here FROM attempt').get() }).toEqual({ attempt_id: 'a1', paused_at: null, started_here: 0 });
  });

  it('upgrades a version-6 phone keeping its cards and its progress, and leaves the table as a new one', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    const columns = () => (raw.prepare('PRAGMA table_info(card)').all() as { name: string; type: string }[]).map((c) => `${c.name} ${c.type}`).sort();
    const asNew = columns();
    raw.exec(`${TO_VERSION_6} PRAGMA foreign_keys = OFF;
      INSERT INTO card (card_id, deck_id, type, front, back, version) VALUES (10, 1, 'basic', 'a', 'b', 3), (11, 1, 'image_occlusion', 'Célula', 'Núcleo', 1);
      INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (3, 11, 'review', 9, 5);
      INSERT INTO pending_change (table_name, record_id, operation, payload_json, user_id) VALUES ('deck', 'draft', 'insert', '{"deck":{}}', 3);`);
    await migrateDbIfNeeded(db);
    expect(columns()).toEqual(asNew);
    expect(raw.prepare('SELECT card_id, front, version, image_id, image_zones FROM card').all().map((r) => ({ ...r }))).toEqual([
      { card_id: 10, front: 'a', version: 3, image_id: null, image_zones: null },
      { card_id: 11, front: 'Célula', version: 1, image_id: null, image_zones: null },
    ]);
    expect(raw.prepare('SELECT status FROM card_state').all().map((r) => ({ ...r }))).toEqual([{ status: 'review' }]);
    expect(queue(raw)).toEqual([{ record_id: 'draft', user_id: 3, rejected_reason: null }]);
  });

  it('upgrades a version-7 phone keeping its questions, whose reviewed card arrives with the next pull', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(`${TO_VERSION_7} PRAGMA foreign_keys = OFF;
      INSERT INTO question (question_id, assessment_id, card_id, position) VALUES (7, 1, 10, 1)`);
    await migrateDbIfNeeded(db);
    expect({ ...raw.prepare('SELECT question_id, card_id, review_card_id FROM question').get() }).toEqual({ question_id: 7, card_id: 10, review_card_id: null });
  });

  it('upgrades a version-9 phone in the middle of an attempt, which goes on without a mark', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(`${TO_VERSION_9} PRAGMA foreign_keys = OFF;
      INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, started_here) VALUES ('a', 1, 3, '2026-12-20T15:00:00.000Z', 1);
      INSERT INTO answer (attempt_id, question_id, selected_option_id, is_correct) VALUES ('a', 101, 102, 0);
      INSERT INTO pending_change (table_name, record_id, operation, payload_json, user_id) VALUES ('answer', 'a:101', 'insert', '{}', 3);`);
    await migrateDbIfNeeded(db);
    expect(raw.prepare('SELECT started_here, marked_option_id FROM attempt').all()).toEqual([{ started_here: 1, marked_option_id: null }]);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM answer JOIN pending_change').get()).toEqual({ n: 1 });
    expect(raw.prepare('SELECT * FROM failed_question').all()).toEqual([]);
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
  });

  it('gives a change that does not say whose it is to the only account that used the phone', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(TO_VERSION_2);
    raw.exec(`PRAGMA user_version = 2; PRAGMA foreign_keys = OFF;
      INSERT INTO sync_log (user_id, device, result) VALUES (3, 'Android', 'success'), (3, 'Android', 'failed');
      INSERT INTO pending_change (table_name, record_id, operation, payload_json) VALUES ('deck', 'draft', 'insert', '{}');`);
    await migrateDbIfNeeded(db);
    expect(queue(raw)).toEqual([{ record_id: 'draft', user_id: 3, rejected_reason: null }]);
  });

  it('can resume after the app dies right after the upgrade commits (version saved in the same transaction)', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(TO_VERSION_2);
    raw.exec('PRAGMA user_version = 2');

    // The app dies before any statement that runs after the upgrade's COMMIT.
    let committed = false;
    const dying: MigratableDatabase = {
      ...db,
      execAsync: async (source) => {
        if (committed) throw new Error('app closed');
        raw.exec(source);
        if (/COMMIT;\s*$/.test(source)) committed = true;
      },
    };
    await migrateDbIfNeeded(dying).catch(() => undefined);

    await expect(migrateDbIfNeeded(db)).resolves.toBeUndefined();
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
  });

  it('is idempotent: a second run keeps existing data and does not fail', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    raw.exec(insertUser);

    await migrateDbIfNeeded(db);

    expect(raw.prepare('SELECT COUNT(*) AS n FROM app_user').get()).toEqual({ n: 1 });
  });

  it('enforces foreign keys after migrating', async () => {
    const { raw, db } = openTestDb();
    await migrateDbIfNeeded(db);
    expect(() =>
      raw.exec("INSERT INTO membership (user_id, institution_id, role) VALUES (99, 99, 'student')"),
    ).toThrow(/FOREIGN KEY/);
  });

  it('replaces a version-1 database (old schema with the role table) with the new schema', async () => {
    const { raw, db } = openTestDb();
    raw.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE role (role_id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE app_user (user_id INTEGER PRIMARY KEY, role_id INT NOT NULL REFERENCES role(role_id), email TEXT);
      CREATE TABLE card_state (student_id INT REFERENCES app_user(user_id), card_id INT);
      INSERT INTO role VALUES (1, 'student');
      INSERT INTO app_user VALUES (1, 1, 'old@unerg.edu.ve');
      INSERT INTO card_state VALUES (1, 1);
      PRAGMA user_version = 1;
    `);

    await migrateDbIfNeeded(db);

    const tables = tableNames(raw);
    expect(tables).toHaveLength(35);
    expect(tables).not.toContain('role');
    expect(raw.prepare('SELECT COUNT(*) AS n FROM app_user').get()).toEqual({ n: 0 });
    raw.exec(insertUser); // new shape: no role_id, personal data optional
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: DATABASE_VERSION });
    expect(raw.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  });
});
