import { dayNumber, dayText, localDay } from '../dates';
import { mergeStreaks, type StreakRow, streakOn, withoutFuture, withStudyDay } from '../streakRules';

const row = (current: number, last: string | null, more: Partial<StreakRow> = {}): StreakRow => ({
  student_id: 3,
  current_days: current,
  best_streak: Math.max(current, more.best_streak ?? 0),
  last_activity_date: last,
  freezes_available: 1,
  last_freeze_date: null,
  ...more,
});
const study = (start: StreakRow, days: string[]) => days.reduce((r, day) => withStudyDay(r, 3, day) ?? r, start);

it('starts at 1, adds one per day and starts again after a missed day, keeping the best one', () => {
  const first = withStudyDay(null, 3, '2026-12-30')!;
  expect(first).toEqual(row(1, '2026-12-30'));
  expect(withStudyDay(first, 3, '2026-12-30')).toBeNull();
  const third = study(first, ['2026-12-31', '2027-01-01']);
  expect(third).toEqual(row(3, '2027-01-01'));
  expect(withStudyDay(third, 3, '2027-01-03')).toEqual(row(1, '2027-01-03', { best_streak: 3 }));
});

it('stands during the next day and is 0 after a missed one', () => {
  const streak = row(6, '2026-12-20');
  expect(['2026-12-20', '2026-12-21', '2026-12-22'].map((day) => streakOn(streak, day))).toEqual([6, 6, 0]);
  expect(streakOn(row(0, null), '2026-12-20')).toBe(0);
});

it('a frozen day keeps the streak without adding to it, and is given back when that day is studied', () => {
  const frozen = row(6, '2026-12-20', { freezes_available: 0, last_freeze_date: '2026-12-21' });
  expect(['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => streakOn(frozen, day))).toEqual([6, 6, 0]);
  expect(withStudyDay(frozen, 3, '2026-12-22')).toMatchObject({ current_days: 7, freezes_available: 0 });
  expect(withStudyDay(frozen, 3, '2026-12-23')).toMatchObject({ current_days: 1, best_streak: 6 });
  expect(withStudyDay(frozen, 3, '2026-12-21')).toMatchObject({ current_days: 7, freezes_available: 1, last_freeze_date: null });
});

it('never goes back when the phone moves to an earlier day (time zone or clock)', () => {
  expect(withStudyDay(row(6, '2026-12-20'), 3, '2026-12-19')).toBeNull();
  expect(streakOn(row(6, '2026-12-20'), '2026-12-19')).toBe(6);
});

it('counts calendar days, also the ones of 23 and 25 hours', () => {
  // Whatever the zone, consecutive local days differ by one.
  for (let i = 0; i < 400; i++) {
    const [a, b] = [i, i + 1].map((d) => localDay(new Date(2026, 0, 1 + d, 23, 59)));
    expect(dayNumber(b) - dayNumber(a)).toBe(1);
    expect(dayText(dayNumber(a) + 1)).toBe(b);
  }
});

describe('mergeStreaks', () => {
  it('keeps the long streak when a phone that was offline for days starts one again', () => {
    const upToDate = row(10, '2026-12-19');
    const stale = row(1, '2026-12-20', { best_streak: 3 });
    expect(mergeStreaks(stale, upToDate)).toEqual(row(11, '2026-12-20'));
  });

  it('keeps the newer streak when a day is really missing, with the best of both', () => {
    expect(mergeStreaks(row(10, '2026-12-15'), row(2, '2026-12-20'))).toEqual(row(2, '2026-12-20', { best_streak: 10 }));
  });

  it('uses the freeze only one phone knew about, and takes the spent one', () => {
    const froze = row(6, '2026-12-18', { freezes_available: 0, last_freeze_date: '2026-12-19' });
    expect(mergeStreaks(froze, row(1, '2026-12-20'))).toEqual(
      row(7, '2026-12-20', { freezes_available: 0, last_freeze_date: '2026-12-19' }),
    );
    // The other phone studied that day, so the freeze is still there.
    expect(mergeStreaks(froze, row(8, '2026-12-20'))).toEqual(row(8, '2026-12-20'));
  });

  it('for every way two phones can share four days: order does not matter, no phone loses days and none are invented', () => {
    const days = [1, 2, 3, 4].map((n) => dayText(dayNumber('2026-12-20') + n));
    const pick = (mask: number) => days.filter((_, i) => mask & (1 << i));
    const start = row(3, '2026-12-20');
    const same = (x: StreakRow, y: StreakRow) => JSON.stringify(x) === JSON.stringify(y);
    const wrong: unknown[] = [];
    for (const frozen of [null, ...days]) {
      const holder = frozen ? { ...start, freezes_available: 0, last_freeze_date: frozen } : start;
      for (let a = 0; a < 16; a++) {
        for (let b = 0; b < 16; b++) {
          const [phoneA, phoneB] = [study(holder, pick(a)), study(start, pick(b))];
          const merged = mergeStreaks(phoneA, phoneB);
          const today = merged.last_activity_date!;
          const ok =
            same(mergeStreaks(phoneB, phoneA), merged) &&
            mergeStreaks(merged, phoneA).current_days === merged.current_days &&
            mergeStreaks(phoneB, merged).current_days === merged.current_days &&
            merged.current_days >= Math.max(streakOn(phoneA, today), streakOn(phoneB, today)) &&
            merged.current_days <= study(holder, pick(a | b)).current_days &&
            merged.best_streak >= merged.current_days;
          if (!ok) wrong.push({ frozen, a: pick(a), b: pick(b), merged });
        }
      }
    }
    // One failed expectation instead of thousands of calls to expect, which take over a minute.
    expect(wrong).toEqual([]);
  });
});

it('the run joined over a freeze that does not count is cut at its day', () => {
  const a = row(4, '2026-12-10', { freezes_available: 0, last_freeze_date: '2026-12-07' });
  const b = row(2, '2026-12-13', { freezes_available: 0, last_freeze_date: '2026-12-12' });
  const merged = row(5, '2026-12-13', { freezes_available: 0, last_freeze_date: '2026-12-12' });
  expect(mergeStreaks(a, b)).toMatchObject({ ...merged, best_streak: 5 });
  expect(mergeStreaks(b, a)).toEqual(mergeStreaks(a, b));
});

it('what is after today is dropped, except a freeze for tomorrow', () => {
  const ahead = row(3, '2027-03-01', { best_streak: 8, freezes_available: 0, last_freeze_date: '2027-03-02' });
  expect(withoutFuture(ahead, '2026-12-20')).toEqual(row(0, null, { best_streak: 8 }));
  const fine = row(3, '2026-12-20', { freezes_available: 0, last_freeze_date: '2026-12-21' });
  expect(withoutFuture(fine, '2026-12-20')).toEqual(fine);
});
