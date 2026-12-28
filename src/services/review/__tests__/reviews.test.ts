/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { openNodeDb, seedTwoInstitutions } from '../../sync/__fixtures__/nodeDb';
import { withForeignKeysOff } from '../../sync/database';
import { ReadOnlyInstitutionError } from '../../sync/recordChange';
import { parseUtc } from '../dates';
import { explainCard, previewRatings, recordReview } from '../reviews';

jest.mock('../../sync', () => ({
  recordChange: jest.requireActual('../../sync/recordChange').recordChange,
  newRecordId: () => jest.requireActual('node:crypto').randomUUID(),
}));

const now = new Date('2026-12-20T15:00:00.000Z');
const at = { studentId: 3, cardId: 10, now };

async function openDb() {
  const node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  return node;
}

/** Card 10 reviewed 10 days ago, stability 10, average 6 s. */
async function openReviewed() {
  const node = await openDb();
  node.raw.exec(`UPDATE card_state SET status = 'review', stability = 10, difficulty = 5, avg_response_ms = 6000,
    last_review_at = '2026-12-10T15:00:00', due_at = '2026-12-20T15:00:00' WHERE card_id = 10`);
  return node;
}

describe('recordReview', () => {
  it('stores the review, the card state and both pending changes', async () => {
    const { db, all } = await openReviewed();
    const saved = await recordReview(db, { ...at, rating: 3, responseTimeMs: 13_000 });

    expect(saved).toMatchObject({ appliedRating: 2, memory: { status: 'review', avgResponseMs: 7750 } });
    expect(all('SELECT * FROM review_log')).toEqual([
      expect.objectContaining({
        review_id: saved.reviewId, occurred_at: now.toISOString(), source: 'review', rating: 3, applied_rating: 2,
        response_time_ms: 13_000, elapsed_days: 10, retrievability: 0.9, new_stability: saved.memory.stability,
        new_difficulty: saved.memory.difficulty, is_synced: 0,
      }),
    ]);
    expect(all('SELECT * FROM card_state WHERE card_id = 10')).toEqual([
      expect.objectContaining({
        status: 'review', stability: saved.memory.stability, last_review_at: now.toISOString(),
        due_at: saved.memory.dueAt!.toISOString(), avg_response_ms: 7750, lapses: 0, is_leech: 0,
      }),
    ]);
    const pending = all<{ table_name: string; record_id: string }>('SELECT table_name, record_id FROM pending_change ORDER BY change_id');
    expect(pending).toEqual([
      { table_name: 'review_log', record_id: saved.reviewId },
      { table_name: 'card_state', record_id: '3:10' },
      { table_name: 'streak', record_id: '3' },
    ]);
  });

  it('writes nothing when any part fails', async () => {
    const { raw, db, all } = await openReviewed();
    const before = all('SELECT * FROM card_state');
    raw.exec(`CREATE TRIGGER fail BEFORE INSERT ON pending_change WHEN NEW.table_name = 'card_state'
      BEGIN SELECT RAISE(ABORT, 'disk full'); END;`);
    await expect(recordReview(db, { ...at, rating: 3, responseTimeMs: 5000 })).rejects.toThrow('disk full');
    expect(all('SELECT * FROM review_log')).toEqual([]);
    expect(all('SELECT * FROM pending_change')).toEqual([]);
    expect(all('SELECT * FROM card_state')).toEqual(before);
    raw.exec('DROP TRIGGER fail');
    await recordReview(db, { ...at, rating: 3, responseTimeMs: 5000 });
    expect(all('SELECT * FROM review_log')).toHaveLength(1);
  });

  it('is not lost when a pull running at the same time rolls back', async () => {
    const { db, all } = await openReviewed();
    const pull = withForeignKeysOff(db, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error('pull failed');
    });
    const saved = recordReview(db, { ...at, rating: 3, responseTimeMs: 5000 });
    await expect(pull).rejects.toThrow('pull failed');
    await saved;
    expect(all('SELECT * FROM review_log')).toHaveLength(1);
  });

  it('logs free practice without touching the card state', async () => {
    const { db, all } = await openReviewed();
    const before = all('SELECT * FROM card_state');
    const saved = await recordReview(db, { ...at, rating: 3, responseTimeMs: 60_000, source: 'practice' });
    expect(saved).toMatchObject({ appliedRating: 3, intervalDays: null, memory: { stability: 10 } });
    expect(all('SELECT * FROM card_state')).toEqual(before);
    expect(all('SELECT source, new_stability, new_difficulty FROM review_log')).toEqual([
      { source: 'practice', new_stability: null, new_difficulty: null },
    ]);
    expect(all('SELECT table_name FROM pending_change')).toEqual([{ table_name: 'review_log' }]);
  });

  it('rejects reviews of a suspended institution', async () => {
    const { raw, db, all } = await openReviewed();
    raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
    await expect(recordReview(db, { ...at, rating: 3, responseTimeMs: 5000 })).rejects.toThrow(ReadOnlyInstitutionError);
    expect(all('SELECT * FROM review_log')).toEqual([]);
  });
});

describe('previewRatings', () => {
  it('gives the interval that recordReview then applies to each rating', async () => {
    const { db } = await openReviewed();
    const previews = await previewRatings(db, { ...at, responseTimeMs: 5000 });
    const days = previews.map((p) => p.intervalDays);
    expect(previews.map((p) => p.rating)).toEqual([1, 2, 3, 4]);
    expect(days[0]).toBe(0);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    for (const preview of previews) {
      const fresh = await openReviewed();
      const saved = await recordReview(fresh.db, { ...at, rating: preview.rating, responseTimeMs: 5000 });
      expect([saved.intervalDays, saved.memory.dueAt]).toEqual([preview.intervalDays, preview.dueAt]);
    }
  });

  it('shows on Good the interval of Hard when the answer was slow', async () => {
    const { db } = await openReviewed();
    const [, hard, good] = await previewRatings(db, { ...at, responseTimeMs: 13_000 });
    expect(good).toMatchObject({ appliedRating: 2, intervalDays: hard.intervalDays });
  });

  it('uses the goal of the student and shortens the intervals near the exam', async () => {
    const { raw, db } = await openReviewed();
    const good = async () => (await previewRatings(db, at))[2].intervalDays;
    const normal = await good();
    raw.exec("INSERT INTO deck_subscription (student_id, deck_id, exam_date) VALUES (3, 1, '2026-12-30')");
    const exam = await good();
    expect(exam / normal).toBeCloseTo(0.46, 1);
    raw.exec('DELETE FROM deck_subscription; UPDATE app_user SET desired_retention = 0.95');
    expect(await good()).toBe(exam);
  });
});

describe('explainCard', () => {
  it('gives the last review, today probability, goal, next interval and time correction', async () => {
    const { raw, db } = await openReviewed();
    raw.prepare(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating,
      response_time_ms, new_stability, new_difficulty) VALUES (?, 3, 10, '2026-12-10T15:00:00.000Z', 'review', 3, 2, 13000, 10, 5)`).run(randomUUID());
    const why = await explainCard(db, { ...at, now: new Date('2026-12-22T15:00:00Z') });
    expect(why).toMatchObject({
      reason: 'at_risk', elapsedDays: 12, targetRetention: 0.9, examDate: null, lastReviewAt: new Date('2026-12-10T15:00:00Z'),
      ifCorrect: { rating: 3, appliedRating: 3 }, lastCorrection: { rating: 3, appliedRating: 2, responseTimeMs: 13_000 },
    });
    expect(why.retrievability).toBeCloseTo((1 + ((19 / 81) * 12) / 10) ** -0.5, 7);
  });

  it('explains a new card and a card brought forward by the exam', async () => {
    const { raw, db } = await openReviewed();
    expect(await explainCard(db, { ...at, cardId: 20 })).toMatchObject({ reason: 'new', retrievability: null, elapsedDays: null, lastCorrection: null });
    raw.exec(`PRAGMA foreign_keys = OFF;
      INSERT INTO deck_assignment (deck_id, section_id, exam_date) VALUES (1, 7, '2026-12-28');
      INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'pending');`);
    expect((await explainCard(db, at)).reason).toBe('at_risk');
    raw.exec("UPDATE enrollment SET status = 'active'");
    expect(await explainCard(db, at)).toMatchObject({ reason: 'exam', targetRetention: 0.95, examDate: '2026-12-28' });
  });
});

it('reads the dates of the phone, the server and SQLite as the same instant', () => {
  const instant = new Date('2026-12-10T15:04:05.120Z');
  expect(parseUtc('2026-12-10T15:04:05.120Z')).toEqual(instant);
  expect(parseUtc('2026-12-10T15:04:05.120345')).toEqual(instant);
  expect(parseUtc('2026-12-10 15:04:05.12')).toEqual(instant);
});
