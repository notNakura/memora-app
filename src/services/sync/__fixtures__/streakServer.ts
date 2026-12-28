// The streak on memora-api, for the tests: settleStreak and updateStreak of src/sync/streak-rules.ts and streak.ts. It
// joins with the phone's mergeStreaks, which has the same rules.
import type { PushRequest, SyncApi, SyncRow } from '../../api/sync';
import { dayNumber, dayText, localDay } from '../../review/dates';
import { mergeStreaks, type StreakRow, withoutFuture } from '../../review/streakRules';

/** The streak that the days with reviews tell by themselves. */
function withDays(row: StreakRow, days: number[]): StreakRow {
  const frozen = row.last_freeze_date && dayNumber(row.last_freeze_date);
  let [current, best] = [0, 0];
  let last: number | null = null;
  for (const day of days) {
    const follows = last !== null && (day === last + 1 || (day === last + 2 && frozen === last + 1));
    current = follows ? current + 1 : 1;
    best = Math.max(best, current);
    last = day;
  }
  return mergeStreaks(row, { ...row, current_days: current, best_streak: best, last_activity_date: last === null ? null : dayText(last) });
}

export function streakServer(studentId: number) {
  const empty: StreakRow = {
    student_id: studentId, current_days: 0, best_streak: 0, last_activity_date: null, freezes_available: 1, last_freeze_date: null,
  };
  const reviewed = new Set<number>();
  const state = { streak: null as StreakRow | null, calls: [] as string[], down: false };

  function settle(claims: StreakRow[]) {
    const today = localDay(new Date());
    const days = [...reviewed].filter((day) => day <= dayNumber(today)).sort((a, b) => a - b);
    const clean = (row: StreakRow): StreakRow => {
      const kept = withoutFuture(row, today);
      const studied = kept.last_freeze_date !== null && days.includes(dayNumber(kept.last_freeze_date));
      return studied ? { ...kept, freezes_available: kept.freezes_available + 1, last_freeze_date: null } : kept;
    };
    state.streak = claims.map(clean).reduce((before, claim) => {
      const total = before.freezes_available + (before.last_freeze_date === null ? 0 : 1);
      const merged = mergeStreaks(before, claim);
      const most = total - (merged.last_freeze_date === null ? 0 : 1);
      return withDays({ ...merged, freezes_available: Math.max(0, Math.min(merged.freezes_available, most)) }, days);
    }, withDays(clean(state.streak ?? empty), days));
  }

  const api: SyncApi = {
    async push(_token, { changes }: PushRequest) {
      state.calls.push(`push ${[...new Set(changes.map((c) => c.table))].join(',')}`);
      const reviews = changes.filter((c) => c.table === 'review_log' && c.payload.source !== 'practice');
      for (const { payload } of reviews) reviewed.add(dayNumber(localDay(new Date(String(payload.occurred_at)))));
      const claims = changes.filter((c) => c.table === 'streak').map((c) => c.payload as StreakRow);
      if (reviews.length || claims.length) settle(claims);
      return { results: changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 };
    },
    async pull() {
      state.calls.push('pull');
      if (state.down) throw new Error('server down');
      return { cursor: 'c', tables: { streak: state.streak ? [{ ...state.streak } as SyncRow] : [] } };
    },
  };
  return { state, api };
}
