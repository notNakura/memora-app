/**
 * @jest-environment node
 */
import type { PushRequest, SyncApi, SyncRow } from '../../api/sync';
import { openNodeDb, seedTwoInstitutions } from '../../sync/__fixtures__/nodeDb';
import { syncNow } from '../../sync/syncNow';
import { recordReview, type ReviewSource } from '../reviews';
import { freezeTomorrow, getStreak } from '../streak';

jest.mock('../../sync', () => ({
  recordChange: jest.requireActual('../../sync/recordChange').recordChange,
  newRecordId: () => jest.requireActual('node:crypto').randomUUID(),
}));

/** Local time of the phone, whatever its zone. */
const on = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);

async function openPhone() {
  const { raw, db, all } = await openNodeDb();
  seedTwoInstitutions(raw);
  const review = (now: Date, source?: ReviewSource) =>
    recordReview(db, { studentId: 3, cardId: 10, rating: 3, responseTimeMs: 3000, now, source });
  const streak = (now: Date) => getStreak(db, 3, now);
  const queued = () => all<{ payload_json: string }>("SELECT payload_json FROM pending_change WHERE table_name = 'streak'").map((p) => JSON.parse(p.payload_json));
  return { raw, db, all, review, streak, queued };
}

/** Like memora-api (src/sync/push.ts): the row with the newest day replaces the other. */
function fakeServer() {
  const state: { streak: SyncRow | null; calls: string[]; down: boolean } = { streak: null, calls: [], down: false };
  const api: SyncApi = {
    async push(_token, { changes }: PushRequest) {
      state.calls.push(`push ${[...new Set(changes.map((c) => c.table))].join(',')}`);
      for (const { payload } of changes.filter((c) => c.table === 'streak')) {
        if (!state.streak || String(payload.last_activity_date) >= String(state.streak.last_activity_date)) state.streak = payload;
      }
      return { results: changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 };
    },
    async pull() {
      state.calls.push('pull');
      if (state.down) throw new Error('server down');
      return { cursor: 'c', tables: { streak: state.streak ? [{ ...state.streak }] : [] } };
    },
  };
  const sync = (phone: { db: Awaited<ReturnType<typeof openPhone>>['db'] }) =>
    syncNow({ db: phone.db, api, call: (fn) => fn('t'), userId: 3, device: 'Android' });
  return { state, sync };
}

it('counts the first review of each local day once, in the same transaction, and queues it', async () => {
  const phone = await openPhone();
  expect(await phone.streak(on(20))).toBeNull();
  await phone.review(on(20, 23, 58));
  await phone.review(on(20, 23, 59));
  expect(phone.queued()).toHaveLength(1);
  await phone.review(on(21, 0, 1));
  expect(await phone.streak(on(21))).toEqual({ currentDays: 2, freezesAvailable: 1, tomorrowFrozen: false, reviewedToday: true });
  expect(phone.queued()).toEqual([
    expect.objectContaining({ student_id: 3, current_days: 1, last_activity_date: '2026-12-20' }),
    { student_id: 3, current_days: 2, best_streak: 2, last_activity_date: '2026-12-21', freezes_available: 1, last_freeze_date: null },
  ]);
  expect(await phone.streak(on(23))).toMatchObject({ currentDays: 0 });
});

it('free practice does not count; a review that cannot be saved does not either, and the other way round', async () => {
  const phone = await openPhone();
  await phone.review(on(20), 'practice');
  expect(await phone.streak(on(20))).toBeNull();
  phone.raw.exec(`CREATE TRIGGER fail BEFORE INSERT ON pending_change WHEN NEW.table_name = 'streak'
    BEGIN SELECT RAISE(ABORT, 'disk full'); END;`);
  await expect(phone.review(on(20))).rejects.toThrow('disk full');
  expect(phone.all("SELECT * FROM review_log WHERE source <> 'practice'")).toEqual([]);
  expect(await phone.streak(on(20))).toBeNull();
});

it('Congelar mañana spends the freeze once and keeps the streak over that day', async () => {
  const phone = await openPhone();
  await freezeTomorrow(phone.db, 3, on(20));
  expect(phone.queued()).toEqual([]);
  await phone.review(on(20));
  await Promise.all([freezeTomorrow(phone.db, 3, on(20)), freezeTomorrow(phone.db, 3, on(20))]);
  expect(await phone.streak(on(20))).toEqual({ currentDays: 1, freezesAvailable: 0, tomorrowFrozen: true, reviewedToday: true });
  expect(await phone.streak(on(22))).toEqual({ currentDays: 1, freezesAvailable: 0, tomorrowFrozen: false, reviewedToday: false });
  await phone.review(on(22));
  expect(await phone.streak(on(22))).toMatchObject({ currentDays: 2 });
});

it('Congelar mañana does not save the streak of a day without reviews', async () => {
  const phone = await openPhone();
  await phone.review(on(20));
  expect(await phone.streak(on(21))).toMatchObject({ currentDays: 1, reviewedToday: false });
  await freezeTomorrow(phone.db, 3, on(21));
  expect(await phone.streak(on(22))).toMatchObject({ currentDays: 0, freezesAvailable: 0 });
});

describe('sync', () => {
  it('two phones: the one that was offline does not erase the days of the other', async () => {
    const { state, sync } = fakeServer();
    const [a, b] = [await openPhone(), await openPhone()];
    await b.review(on(10));
    await sync(b);
    for (const day of [11, 12, 13]) await a.review(on(day));
    await sync(a);
    expect(state.streak).toMatchObject({ current_days: 4, last_activity_date: '2026-12-13' });
    await b.review(on(14)); // Offline since the 10th: here the streak started again.
    expect(await b.streak(on(14))).toMatchObject({ currentDays: 1 });

    state.calls = [];
    expect(await sync(b)).toMatchObject({ result: 'success' });
    expect(state.calls).toEqual(['push review_log,card_state', 'pull', 'push streak']);
    expect(state.streak).toMatchObject({ current_days: 5, best_streak: 5, last_activity_date: '2026-12-14' });
    expect(await b.streak(on(14))).toMatchObject({ currentDays: 5 });
    expect(b.queued()).toEqual([]);
    await sync(a);
    expect(await a.streak(on(14))).toMatchObject({ currentDays: 5 });
    state.calls = [];
    await sync(a);
    expect(state.calls).toEqual(['pull']);
  });

  it('repairs the server when another phone replaced the streak, and keeps the queue if the pull fails', async () => {
    const { state, sync } = fakeServer();
    const phone = await openPhone();
    for (const day of [11, 12, 13]) await phone.review(on(day));
    state.down = true;
    await sync(phone);
    expect(phone.queued()).toHaveLength(3);
    state.down = false;
    await sync(phone);
    state.streak = { student_id: 3, current_days: 1, best_streak: 1, last_activity_date: '2026-12-14', freezes_available: 1, last_freeze_date: null };
    await sync(phone);
    expect(state.streak).toMatchObject({ current_days: 4, best_streak: 4 });
  });
});
