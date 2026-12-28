import { default_w, FSRSVersion } from 'ts-fsrs';
import {
  applyReview, applyTimeCorrection, type CardMemory, intervalFor, NEW_CARD, type Rating, retrievabilityAt, targetRetention,
} from '../fsrs';

const T0 = new Date('2026-12-01T15:00:00.000Z');
const daysAfter = (days: number, from = T0) => new Date(from.getTime() + days * 86_400_000);
const memory = (over: Partial<CardMemory> = {}): CardMemory => ({
  ...NEW_CARD, status: 'review', stability: 10, difficulty: 5, lastReviewAt: T0, dueAt: daysAfter(10), avgResponseMs: 6000, ...over,
});
const review = (before: CardMemory, rating: Rating, over: { responseTimeMs?: number; at?: Date; retention?: number } = {}) =>
  applyReview(before, { rating, responseTimeMs: 5000, at: daysAfter(10), retention: 0.9, ...over });

describe('formulas of docs/05_logica_fsrs.md', () => {
  it('uses the FSRS-5 defaults: 19 parameters and its curve', () => {
    expect(FSRSVersion).toContain('FSRS-5');
    expect(default_w).toHaveLength(19);
    const curve = (t: number, s: number) => (1 + ((19 / 81) * t) / s) ** -0.5;
    for (const [t, s] of [[0, 5], [3, 5], [6, 7.45], [40, 12]]) {
      expect(retrievabilityAt(memory({ stability: s }), daysAfter(t))).toBeCloseTo(curve(t, s), 7);
    }
  });

  it('recalls at 90 % when as many days as the stability have passed', () => {
    expect(retrievabilityAt(memory({ stability: 12 }), daysAfter(12))).toBeCloseTo(0.9, 8);
  });

  it('spaces the reviews by S / (19/81) · (retention^-2 − 1): S days at 0.90 and about 0.46 · S at 0.95', () => {
    expect(intervalFor(100, 0.9)).toBe(100);
    expect(intervalFor(100, 0.95)).toBe(46);
    expect(intervalFor(100, 0.8)).toBe(Math.round((100 / (19 / 81)) * (0.8 ** -2 - 1)));
  });
});

describe('time correction', () => {
  it('turns Good into Hard only above twice the average', () => {
    expect(applyTimeCorrection(3, 12_001, 6000)).toBe(2);
    expect(applyTimeCorrection(3, 12_000, 6000)).toBe(3);
    expect(applyTimeCorrection(4, 60_000, 6000)).toBe(4);
    expect(applyTimeCorrection(1, 60_000, 6000)).toBe(1);
    expect(applyTimeCorrection(3, 60_000, null)).toBe(3);
  });

  it('schedules the corrected answer exactly as Hard and moves the average', () => {
    const slow = review(memory(), 3, { responseTimeMs: 14_000 });
    expect(slow.appliedRating).toBe(2);
    expect(slow.memory).toEqual(review(memory(), 2, { responseTimeMs: 14_000 }).memory);
    expect(slow.memory.avgResponseMs).toBe(8000);
    expect(review(NEW_CARD, 3, { responseTimeMs: 7000 }).memory.avgResponseMs).toBe(7000);
  });
});

describe('card status', () => {
  it('goes new → learning → review → mastered', () => {
    const first = review(NEW_CARD, 3, { at: T0 });
    expect(first).toMatchObject({ intervalDays: 0, retrievability: null, elapsedDays: 0, memory: { status: 'learning', format: 'choice' } });
    const second = review(first.memory, 3, { at: first.memory.dueAt! });
    expect(second.memory.status).toBe('review');
    expect(second.intervalDays).toBeGreaterThanOrEqual(1);
    let current = second.memory;
    for (let i = 0; i < 10 && current.status !== 'mastered'; i++) {
      current = review(current, 3, { at: current.dueAt!, responseTimeMs: 4000 - i * 100 }).memory;
    }
    expect(current).toMatchObject({ status: 'mastered', format: 'typing' });
    expect(current.stability).toBeGreaterThan(21);
  });

  it('is mastered only when the answer beats the average, and stays mastered while recalled', () => {
    const strong = { stability: 20, dueAt: daysAfter(20) };
    expect(review(memory(strong), 3, { responseTimeMs: 6000, at: daysAfter(20) }).memory.status).toBe('review');
    expect(review(memory(strong), 3, { responseTimeMs: 5999, at: daysAfter(20) }).memory.status).toBe('mastered');
    expect(review(memory({ ...strong, status: 'mastered' }), 3, { responseTimeMs: 7000, at: daysAfter(20) }).memory.status).toBe('mastered');
  });

  it('returns to learning on a failure, and is a leech from the 8th', () => {
    const failed = review(memory({ status: 'mastered', stability: 40, lapses: 6 }), 1);
    expect(failed).toMatchObject({ intervalDays: 0, memory: { status: 'learning', lapses: 7, isLeech: false, format: 'choice' } });
    expect(review(failed.memory, 1).memory).toMatchObject({ lapses: 8, isLeech: true });
  });

  it('asks to type the answer above 7 days of stability', () => {
    expect(review(memory({ stability: 3 }), 2, { at: daysAfter(1) }).memory).toMatchObject({ format: 'choice' });
    expect(review(memory(), 3).memory).toMatchObject({ format: 'typing' });
  });
});

it('is deterministic and gives the same state when review_log is replayed', () => {
  const log: [Rating, number, number][] = [[3, 0, 5000], [3, 0.01, 4000], [3, 4, 30_000], [1, 9, 8000], [3, 9.01, 5000], [4, 12, 3000]];
  const replay = (trip: (m: CardMemory) => CardMemory) =>
    log.reduce((m, [rating, day, responseTimeMs]) => trip(review(m, rating, { at: daysAfter(day), responseTimeMs }).memory), NEW_CARD as CardMemory);
  const twoDecimals = (n: number | null) => (n === null ? null : Number(n.toFixed(2)));
  // NUMERIC(8,2) and NUMERIC(4,2) in PostgreSQL lose nothing.
  expect(replay((m) => ({ ...m, stability: twoDecimals(m.stability), difficulty: twoDecimals(m.difficulty) }))).toEqual(replay((m) => m));
});

it('does not break when the phone clock goes back', () => {
  expect(review(memory(), 3, { at: daysAfter(-2) })).toMatchObject({ elapsedDays: 0, retrievability: 1 });
});

it('raises the goal from 14 days before the exam to the exam day', () => {
  expect(targetRetention(0.9, null, '2026-12-01')).toBe(0.9);
  expect(targetRetention(0.9, '2026-12-16', '2026-12-01')).toBe(0.9);
  expect(targetRetention(0.9, '2026-12-15', '2026-12-01')).toBe(0.95);
  expect(targetRetention(0.9, '2026-12-01', '2026-12-01')).toBe(0.95);
  expect(targetRetention(0.9, '2026-11-30', '2026-12-01')).toBe(0.9);
  expect(targetRetention(0.97, '2026-12-05', '2026-12-01')).toBe(0.97);
});
