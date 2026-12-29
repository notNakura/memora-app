// Data of Progreso (15), read only from the local database so it works offline.
import { getStreak, type Streak } from '../../services/review';
import { isMastered, readStudiedUnits, type UnitCards } from '../../services/review/mastery';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { readPassedChallenges } from '../challenge/challengeResult';

export const STREAK_BADGE_DAYS = 7;

export type CardCounts = { mastered: number; review: number; learning: number; fresh: number };
/** `current` of `target` cards of a unit, or days in a row. */
export type Goal = { kind: 'unit'; unit: UnitName; current: number; target: number } | { kind: 'streak'; current: number; target: number };
export type UnitName = { number: number; subjectCode: string };
export type Badges = { unitMastered: boolean; sevenDays: boolean; firstChallenge: boolean };

export type ProgressData = {
  /** Null once the person is no longer in it: the next sync takes it, with its cards, off the phone. */
  institution: { name: string; isSuspended: boolean } | null;
  /** They study without an institution. */
  isAlone: boolean;
  /** They have cards in personal decks, which count here whatever the institution is. */
  hasPersonal: boolean;
  /** Of the active institution and the personal decks, like everything down to `goal`. */
  total: number;
  counts: CardCounts;
  /** 0-100; null while no card has been reviewed. */
  mastery: number | null;
  reviewedThisWeek: number;
  /** Mastered right now: it changes when a card is forgotten or added. */
  masteredUnits: UnitName[];
  goal: Goal | null;
  /** Of the whole account. */
  streak: Streak | null;
  bestStreak: number;
  badges: Badges;
};

/** Rounded as in Mazos, but 100 only when all of them are mastered. */
export const masteryPercent = (mastered: number, total: number) =>
  mastered === total ? 100 : Math.min(99, Math.round((100 * mastered) / total));

/** Of a unit with a number, which always has a subject. */
const nameOf = (unit: UnitCards): UnitName => ({ number: unit.unitNumber!, subjectCode: unit.subjectCode! });

/** The unit closest to being mastered among the ones already started, else the first one; without any, the streak badge. */
export function nextGoal(units: UnitCards[], streakDays: number, hasSevenDays: boolean): Goal | null {
  const started = (u: UnitCards) => (u.mastered + u.review + u.learning > 0 ? 1 : 0);
  const [unit] = units
    .filter((u) => u.unitNumber !== null && !isMastered(u))
    .sort((a, b) => started(b) - started(a) || b.mastered / b.total - a.mastered / a.total || a.unitNumber! - b.unitNumber! || a.total - b.total);
  if (unit) return { kind: 'unit', unit: nameOf(unit), current: unit.mastered, target: unit.total };
  return hasSevenDays ? null : { kind: 'streak', current: streakDays, target: STREAK_BADGE_DAYS };
}

function startOfWeek(now: Date): Date {
  const daysSinceMonday = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday);
}

/** `hasSeenMastered`: this phone already showed Unidad dominada (16) to the person. */
type Input = { userId: number; institutionId: number | null; now: Date; hasSeenMastered?: boolean };

/** Waits for a pull that is being written, so it never mixes old and new data. */
export const loadProgress = (db: SyncDatabase, input: Input): Promise<ProgressData> => runExclusive(db, () => read(db, input));

async function read(db: SyncDatabase, { userId, institutionId, now, hasSeenMastered = false }: Input): Promise<ProgressData> {
  const institution = await db.getFirstAsync<{ name: string; status: string }>('SELECT name, status FROM institution WHERE institution_id = ?', [institutionId]);
  const everywhere = await readStudiedUnits(db, userId, startOfWeek(now));
  const units = everywhere.filter((u) => u.institutionId === institutionId || u.institutionId === null);
  const sum = (key: 'total' | 'mastered' | 'review' | 'learning' | 'recent') => units.reduce((n, u) => n + u[key], 0);
  const [total, mastered, review, learning] = [sum('total'), sum('mastered'), sum('review'), sum('learning')];

  const streak = await getStreak(db, userId, now);
  const best = await db.getFirstAsync<{ best_streak: number }>('SELECT best_streak FROM streak WHERE student_id = ?', [userId]);
  const bestStreak = best?.best_streak ?? 0;
  const received = await db.getAllAsync<{ code: string }>(
    'SELECT b.code FROM user_badge ub JOIN badge b ON b.badge_id = ub.badge_id WHERE ub.student_id = ?',
    [userId],
  );
  const has = (code: string) => received.some((b) => b.code === code);
  const unsent = await db.getFirstAsync(
    `SELECT 1 FROM pending_change WHERE user_id = ? AND table_name = 'review_log' AND rejected_reason IS NULL
        AND json_extract(payload_json, '$.source') IS NOT 'practice' LIMIT 1`,
    [userId],
  );
  // The server gives the badges; until the next sync, the phone applies the same rules to what it has. The server counts
  // the reviews in order, so a unit that was mastered earns its badge even if a card was forgotten before sending them.
  const badges = {
    unitMastered: has('UNIT_MASTERED') || everywhere.some(isMastered) || (hasSeenMastered && unsent !== null),
    sevenDays: has('STREAK_7') || bestStreak >= STREAK_BADGE_DAYS,
    firstChallenge: has('FIRST_CHALLENGE') || (await readPassedChallenges(db, userId)).length > 0,
  };
  return {
    institution: institution && { name: institution.name, isSuspended: institution.status === 'suspended' },
    isAlone: institutionId === null,
    hasPersonal: units.some((u) => u.institutionId === null),
    total,
    counts: { mastered, review, learning, fresh: total - mastered - review - learning },
    mastery: mastered + review + learning === 0 ? null : masteryPercent(mastered, total),
    reviewedThisWeek: sum('recent'),
    masteredUnits: units.filter((u) => u.unitNumber !== null && isMastered(u)).map(nameOf),
    goal: total === 0 ? null : nextGoal(units, streak?.currentDays ?? 0, badges.sevenDays),
    streak,
    bestStreak,
    badges,
  };
}

/** Points of "Tu memoria": one per card, or `max` shared out when there are more; a state with cards always gets one. */
export function dotsOf(counts: number[], max = 60): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= max) return counts;
  const dots = counts.map((n) => (n === 0 ? 0 : Math.max(1, Math.round((n * max) / total))));
  dots[dots.indexOf(Math.max(...dots))] += max - dots.reduce((a, b) => a + b, 0);
  return dots;
}
