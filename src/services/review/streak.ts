// The student's streak in the local database. Every write goes through recordChange, so it is synced.
import { recordChange } from '../sync';
import { runExclusive, type SyncDatabase } from '../sync/database';
import { dayNumber, dayText, localDay } from './dates';
import { type StreakRow, streakOn, withStudyDay } from './streakRules';

export type Streak = {
  /** As of today: 0 once a day passed without reviewing or freezing it. */
  currentDays: number;
  freezesAvailable: number;
  tomorrowFrozen: boolean;
  /** Without a review today the streak is lost even if tomorrow is frozen. */
  reviewedToday: boolean;
};

const readRow = (db: SyncDatabase, studentId: number) =>
  db.getFirstAsync<StreakRow>(
    `SELECT student_id, current_days, best_streak, last_activity_date, freezes_available, last_freeze_date
       FROM streak WHERE student_id = ?`,
    [studentId],
  );

const save = (db: SyncDatabase, row: StreakRow) => recordChange(db, 'streak', row.student_id, 'insert', row);

const tomorrowOf = (now: Date) => dayText(dayNumber(localDay(now)) + 1);

/** Null before the first review. */
export async function getStreak(db: SyncDatabase, studentId: number, now: Date): Promise<Streak | null> {
  const row = await readRow(db, studentId);
  if (!row) return null;
  return {
    currentDays: streakOn(row, localDay(now)),
    freezesAvailable: row.freezes_available,
    tomorrowFrozen: row.last_freeze_date?.slice(0, 10) === tomorrowOf(now),
    reviewedToday: row.last_activity_date?.slice(0, 10) === localDay(now),
  };
}

/** Counts the day of a review. Runs inside the review's transaction: both are saved, or neither. */
export async function countStudyDay(db: SyncDatabase, studentId: number, at: Date): Promise<void> {
  const next = withStudyDay(await readRow(db, studentId), studentId, localDay(at));
  if (next) await save(db, next);
}

/** "Congelar mañana" (RF-34). Does nothing without a streak to protect or a freeze to spend. */
export function freezeTomorrow(db: SyncDatabase, studentId: number, now: Date): Promise<void> {
  return runExclusive(db, async () => {
    const row = await readRow(db, studentId);
    const tomorrow = tomorrowOf(now);
    if (!row || row.freezes_available < 1 || row.last_freeze_date?.slice(0, 10) === tomorrow) return;
    if (streakOn(row, localDay(now)) === 0) return;
    await save(db, { ...row, freezes_available: row.freezes_available - 1, last_freeze_date: tomorrow });
  });
}
