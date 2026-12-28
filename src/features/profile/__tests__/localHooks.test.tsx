import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Pressable, Text } from 'react-native';
import type { StreakRow } from '../../../services/review/streakRules';
import type { SyncOutcome } from '../../../services/sync';

// Local database double: answers the queries of the two hooks.
type FakeDb = {
  lastLog: { occurred_at: string; result: string } | null;
  lastSuccess: { occurred_at: string } | null;
  pending: number;
  reviews: number;
  streak: StreakRow | null;
  getFirstAsync: jest.Mock<Promise<unknown>, [string, unknown[]]>;
};
const mockDb: FakeDb = {
  lastLog: null as { occurred_at: string; result: string } | null,
  lastSuccess: null as { occurred_at: string } | null,
  pending: 0,
  reviews: 0,
  streak: null as StreakRow | null,
  getFirstAsync: jest.fn(async (sql: string, _params: unknown[]): Promise<unknown> => {
    if (sql.includes('FROM pending_change')) return { total: mockDb.pending, reviews: mockDb.reviews, rejected: 0 };
    if (sql.includes("result = 'success'")) return mockDb.lastSuccess;
    if (sql.includes('FROM sync_log')) return mockDb.lastLog;
    if (sql.includes('FROM streak')) return mockDb.streak;
    return null;
  }),
};
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));

let mockFinished: ((o: SyncOutcome) => void) | null = null;
const mockRequestSync = jest.fn(async () => undefined);
jest.mock('../../../services/sync', () => ({
  onSyncFinished: (listener: (o: SyncOutcome) => void) => {
    mockFinished = listener;
    return () => {
      mockFinished = null;
    };
  },
  requestSync: () => mockRequestSync(),
  countPending: jest.requireActual('../../../services/sync/pending').countPending,
}));
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 7 } }) }));

const mockFreeze = jest.fn(async () => undefined);
jest.mock('../../../services/review', () => ({ ...jest.requireActual('../../../services/review'), freezeTomorrow: () => mockFreeze() }));

import { localDay } from '../../../services/review/dates';
import { useStreakInfo } from '../useStreakInfo';
import { useSyncStatus } from '../useSyncStatus';

function SyncProbe() {
  const { status, sync } = useSyncStatus();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="sync" onPress={() => sync()}>
      <Text>{JSON.stringify(status)}</Text>
    </Pressable>
  );
}

function StreakProbe() {
  const { streak, freeze } = useStreakInfo();
  return <Text onPress={freeze}>{JSON.stringify(streak)}</Text>;
}

const outcome = (o: Partial<SyncOutcome>): SyncOutcome => ({
  result: 'success',
  offline: false,
  sent: 0,
  received: 0,
  conflicts: 0,
  rejected: 0,
  notices: [],
  ...o,
});

beforeEach(() => {
  mockDb.lastLog = null;
  mockDb.lastSuccess = null;
  mockDb.pending = 0;
  mockDb.reviews = 0;
  mockDb.streak = null;
  mockRequestSync.mockClear();
});

describe('useSyncStatus (latest sync_log row)', () => {
  it('reads the latest sync_log row and the pending changes', async () => {
    mockDb.lastLog = { occurred_at: '2026-11-20 18:05:00', result: 'failed' };
    mockDb.lastSuccess = { occurred_at: '2026-11-20 14:05:00' };
    mockDb.pending = 14;
    mockDb.reviews = 13;
    await render(<SyncProbe />);
    expect(
      await screen.findByText(
        JSON.stringify({ online: false, pendingChanges: 14, pendingReviews: 13, lastSyncedAt: '2026-11-20T14:05:00Z', syncing: false }),
      ),
    ).toBeTruthy();
    // Every query asks only for the signed-in account.
    for (const [sql, params] of mockDb.getFirstAsync.mock.calls) {
      expect(sql).toContain('user_id = ?');
      expect(params[0]).toBe(7);
    }
  });

  it('refreshes after every finished sync and asks for one to the automatic sync', async () => {
    await render(<SyncProbe />);
    await fireEvent.press(screen.getByRole('button', { name: 'sync' }));
    expect(mockRequestSync).toHaveBeenCalledTimes(1);

    mockDb.lastLog = { occurred_at: '2026-11-21 09:00:00', result: 'success' };
    mockDb.lastSuccess = { occurred_at: '2026-11-21 09:00:00' };
    await act(async () => mockFinished?.(outcome({})));
    expect(
      await screen.findByText(
        JSON.stringify({ online: true, pendingChanges: 0, pendingReviews: 0, lastSyncedAt: '2026-11-21T09:00:00Z', syncing: false }),
      ),
    ).toBeTruthy();
  });
});

describe('useStreakInfo (local streak row)', () => {
  it('is null without a row, and is read again after a sync', async () => {
    await render(<StreakProbe />);
    expect(await screen.findByText('null')).toBeTruthy();
    mockDb.streak = {
      student_id: 7, current_days: 6, best_streak: 9, last_activity_date: localDay(new Date()), freezes_available: 1, last_freeze_date: null,
    };
    await act(async () => mockFinished?.(outcome({})));
    expect(await screen.findByText(JSON.stringify({ currentDays: 6, freezesAvailable: 1, tomorrowFrozen: false, reviewedToday: true }))).toBeTruthy();
    mockDb.streak.last_activity_date = '2026-01-01';
    await act(async () => mockFinished?.(outcome({})));
    expect(await screen.findByText(/"currentDays":0/)).toBeTruthy();
  });

  it('freezing tomorrow is sent right away, and not when it could not be saved', async () => {
    mockRequestSync.mockClear();
    await render(<StreakProbe />);
    mockFreeze.mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(await screen.findByText('null'));
    expect(mockRequestSync).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('null'));
    expect(mockRequestSync).toHaveBeenCalledTimes(1);
  });

  it('is read again at midnight with the screen open, every day', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 30), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    try {
      mockDb.streak = {
        student_id: 7, current_days: 6, best_streak: 9, last_activity_date: '2026-12-28', freezes_available: 1, last_freeze_date: null,
      };
      const view = await render(<StreakProbe />);
      expect(screen.getByText(/"currentDays":6.*"reviewedToday":true/)).toBeTruthy();
      await act(async () => jest.advanceTimersByTime(31_000));
      expect(screen.getByText(/"currentDays":6.*"reviewedToday":false/)).toBeTruthy();
      await act(async () => jest.advanceTimersByTime(86_400_000));
      expect(screen.getByText(/"currentDays":0/)).toBeTruthy();
      await view.unmount();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('is read again when the application returns to the foreground on another day', async () => {
    const listen = jest.spyOn(AppState, 'addEventListener');
    mockDb.streak = {
      student_id: 7, current_days: 6, best_streak: 9, last_activity_date: localDay(new Date()), freezes_available: 1, last_freeze_date: null,
    };
    await render(<StreakProbe />);
    expect(await screen.findByText(/"currentDays":6/)).toBeTruthy();
    jest.useFakeTimers({ now: Date.now() + 2 * 86_400_000, doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    const change = listen.mock.calls.findLast(([type]) => type === 'change')![1];
    await act(async () => change('active'));
    jest.useRealTimers();
    expect(await screen.findByText(/"currentDays":0/)).toBeTruthy();
    listen.mockRestore();
  });
});
