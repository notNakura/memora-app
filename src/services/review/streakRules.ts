// Pure rules of the streak (docs/05_logica_fsrs.md, "Racha"). Days are the person's calendar days, YYYY-MM-DD.
import { dayNumber } from './dates';

export type StreakRow = {
  student_id: number;
  /** Days with at least one review in the run that ends on last_activity_date; frozen days do not add. */
  current_days: number;
  best_streak: number;
  last_activity_date: string | null;
  freezes_available: number;
  /** Always a day without reviews once it is past: studying on a frozen day gives the freeze back. */
  last_freeze_date: string | null;
};

const newStreak = (studentId: number): StreakRow => ({
  student_id: studentId,
  current_days: 0,
  best_streak: 0,
  last_activity_date: null,
  freezes_available: 1,
  last_freeze_date: null,
});

const numberOf = (day: string | null) => (day === null ? null : dayNumber(day));

/** The streak as it stands on `today`: 0 once a day passed without reviewing or freezing it. */
export function streakOn(row: StreakRow, today: string): number {
  const last = numberOf(row.last_activity_date);
  if (last === null) return 0;
  const missed = dayNumber(today) - last - 1;
  if (missed <= 0) return row.current_days;
  return missed === 1 && numberOf(row.last_freeze_date) === last + 1 ? row.current_days : 0;
}

/** The streak after reviewing on `today`; null when nothing changes (today, or a later day, already counted). */
export function withStudyDay(row: StreakRow | null, studentId: number, today: string): StreakRow | null {
  const before = row ?? newStreak(studentId);
  if (before.last_activity_date !== null && dayNumber(today) <= dayNumber(before.last_activity_date)) return null;
  const current = streakOn(before, today) + 1;
  const unusedFreeze = numberOf(before.last_freeze_date) === dayNumber(today);
  return {
    ...before,
    current_days: current,
    best_streak: Math.max(before.best_streak, current),
    last_activity_date: today,
    freezes_available: before.freezes_available + (unusedFreeze ? 1 : 0),
    last_freeze_date: unusedFreeze ? null : before.last_freeze_date,
  };
}

/** First and last day of the run; a frozen day inside it takes one more calendar day. */
function runOf(row: StreakRow): { first: number; last: number } | null {
  const last = numberOf(row.last_activity_date);
  if (last === null || row.current_days === 0) return null;
  const first = last - row.current_days + 1;
  const freeze = numberOf(row.last_freeze_date);
  return { first: freeze !== null && freeze >= first && freeze < last ? first - 1 : first, last };
}

function studied(row: StreakRow, day: number): boolean {
  const run = runOf(row);
  return run !== null && day >= run.first && day <= run.last && numberOf(row.last_freeze_date) !== day;
}

/** The row whose freezes count: the one that froze the latest day, unless the other phone studied that day. */
function freezeHolder(a: StreakRow, b: StreakRow): StreakRow {
  const [aFreeze, bFreeze] = [numberOf(a.last_freeze_date), numberOf(b.last_freeze_date)];
  if (aFreeze !== null && studied(b, aFreeze)) return b;
  if (bFreeze !== null && studied(a, bFreeze)) return a;
  if (aFreeze !== bFreeze) return (aFreeze ?? -Infinity) > (bFreeze ?? -Infinity) ? a : b;
  return a.freezes_available <= b.freezes_available ? a : b;
}

/** Two phones can spend the same freeze on different days: the run of the one that does not count is cut at its day. */
function withoutLostFreeze(row: StreakRow, other: StreakRow, kept: number | null): StreakRow {
  const run = runOf(row);
  const lost = numberOf(row.last_freeze_date);
  if (!run || lost === null || lost === kept || lost < run.first || lost >= run.last || studied(other, lost)) return row;
  return { ...row, current_days: run.last - lost };
}

/** What a clock that was ahead left after `today` does not count: neither the days nor a freeze beyond tomorrow. */
export function withoutFuture(row: StreakRow, today: string): StreakRow {
  const now = dayNumber(today);
  const [last, frozen] = [numberOf(row.last_activity_date), numberOf(row.last_freeze_date)];
  return {
    ...row,
    ...(last !== null && last > now && { current_days: 0, last_activity_date: null }),
    ...(frozen !== null && frozen > now + 1 && { freezes_available: row.freezes_available + 1, last_freeze_date: null }),
  };
}

/**
 * One streak out of the ones two phones counted without seeing each other: their runs are joined when no day is
 * missing between them, so neither phone's days are lost whichever syncs last. The server uses the same rules
 * (memora-api, src/sync/streak-rules.ts): change both.
 */
export function mergeStreaks(a: StreakRow, b: StreakRow): StreakRow {
  const { freezes_available, last_freeze_date } = freezeHolder(a, b);
  const freeze = numberOf(last_freeze_date);
  const rows = [withoutLostFreeze(a, b, freeze), withoutLostFreeze(b, a, freeze)];
  const [newer, older] = (numberOf(a.last_activity_date) ?? -Infinity) >= (numberOf(b.last_activity_date) ?? -Infinity) ? rows : rows.reverse();
  const [run, before] = [runOf(newer), runOf(older)];

  let current = newer.current_days;
  if (run && before) {
    const joined = before.last >= run.first - 1 || (freeze === run.first - 1 && before.last === run.first - 2);
    const frozenBetween = freeze !== null && freeze > before.last && freeze < run.last ? 1 : 0;
    if (joined) current = Math.max(current, older.current_days + run.last - before.last - frozenBetween);
  }
  return {
    student_id: newer.student_id,
    current_days: current,
    best_streak: Math.max(a.best_streak, b.best_streak, current),
    last_activity_date: newer.last_activity_date,
    freezes_available,
    last_freeze_date,
  };
}
