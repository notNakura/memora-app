/**
 * @jest-environment node
 */
import { openNodeDb, seedTwoInstitutions } from '../../sync/__fixtures__/nodeDb';
import { streakServer } from '../../sync/__fixtures__/streakServer';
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

function fakeServer() {
  const { state, api } = streakServer(3);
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
  const today = (date: Date) =>
    jest.useFakeTimers({ now: date, doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask'] });
  beforeEach(() => void today(on(14)));
  afterEach(() => void jest.useRealTimers());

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
    // The server already counted the reviews: there is no streak left to send.
    expect(state.calls).toEqual(['push review_log,card_state', 'pull']);
    expect(state.streak).toMatchObject({ current_days: 5, best_streak: 5, last_activity_date: '2026-12-14' });
    expect(await b.streak(on(14))).toMatchObject({ currentDays: 5 });
    expect(b.queued()).toEqual([]);
    await sync(a);
    expect(await a.streak(on(14))).toMatchObject({ currentDays: 5 });
    state.calls = [];
    await sync(a);
    expect(state.calls).toEqual(['pull']);
  });

  it('keeps the queue if the download fails', async () => {
    const { state, sync } = fakeServer();
    const phone = await openPhone();
    for (const day of [11, 12, 13]) await phone.review(on(day));
    state.down = true;
    await sync(phone);
    expect(phone.queued()).toHaveLength(3);
    state.down = false;
    await sync(phone);
    expect(state.streak).toMatchObject({ current_days: 3, best_streak: 3 });
    expect(phone.queued()).toEqual([]);
  });

  const row = (phone: Awaited<ReturnType<typeof openPhone>>) => phone.all('SELECT * FROM streak')[0];

  it.each([[false], [true]])('two phones that spent the same freeze offline on different days end with the streak of the server', async (reversed) => {
    const { state, sync } = fakeServer();
    const phones = [await openPhone(), await openPhone()];
    const [a, b] = phones;
    await a.review(on(5));
    await sync(a);
    await sync(b);
    // a freezes the 6th and goes on; b, that did not know, freezes the 9th.
    await freezeTomorrow(a.db, 3, on(5));
    await a.review(on(7));
    await a.review(on(8));
    await b.review(on(8));
    await freezeTomorrow(b.db, 3, on(8));
    await b.review(on(10));
    if (reversed) phones.reverse();
    for (let round = 0; round < 2; round++) for (const phone of phones) await sync(phone);
    // Only the freeze of the 9th counts: the 6th is a missed day, so the run is the 7th, 8th and 10th.
    expect(state.streak).toMatchObject({ current_days: 3, last_activity_date: '2026-12-10', freezes_available: 0, last_freeze_date: '2026-12-09' });
    expect(row(a)).toEqual(state.streak);
    expect(row(b)).toEqual(state.streak);
  });

  it('a freeze the server gives back is seen on the phone that spent it, also when the streak was lost later', async () => {
    const { state, sync } = fakeServer();
    const [a, b] = [await openPhone(), await openPhone()];
    await a.review(on(5));
    await freezeTomorrow(a.db, 3, on(5));
    await sync(a);
    expect(await a.streak(on(5))).toMatchObject({ freezesAvailable: 0 });
    await b.review(on(6));
    await b.review(on(10));
    await sync(b);
    await sync(a);
    expect(await a.streak(on(10))).toMatchObject({ currentDays: 1, freezesAvailable: 1 });
    expect(row(a)).toEqual(state.streak);
  });

  it('a streak in the future, of a clock ahead, is dropped and today counts again', async () => {
    const { state, sync } = fakeServer();
    const phone = await openPhone();
    await phone.review(on(12));
    await phone.review(on(13));
    await sync(phone);
    await phone.review(on(30));
    await freezeTomorrow(phone.db, 3, on(30));
    await sync(phone);
    expect(row(phone)).toMatchObject({ current_days: 2, last_activity_date: '2026-12-13', freezes_available: 1, last_freeze_date: null });
    await phone.review(on(14));
    await sync(phone);
    expect(await phone.streak(on(14))).toMatchObject({ currentDays: 3 });
    expect(row(phone)).toEqual(state.streak);
  });

  it('whatever two phones do offline and in whatever order they sync, both end with the streak of the server', async () => {
    let seed = 41;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % 1000 % n;
    for (let story = 0; story < 25; story++) {
      const { state, sync } = fakeServer();
      const phones = [await openPhone(), await openPhone()];
      for (let day = 1; day <= 10; day++) {
        today(on(day));
        for (const phone of phones) {
          if (random(3) > 0) await phone.review(on(day));
          if (random(4) === 0) await freezeTomorrow(phone.db, 3, on(day));
          if (random(4) === 0) await sync(phone);
        }
      }
      for (let round = 0; round < 2; round++) for (const phone of phones) await sync(phone);
      for (const phone of phones) expect([story, row(phone)]).toEqual([story, state.streak ?? row(phone)]);
    }
  });
});
