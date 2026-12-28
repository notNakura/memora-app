/**
 * @jest-environment node
 */
// Two people on the same phone: Luis (3) leaves changes without sending and Ana (4) signs in.
import { ApiError } from '../../api/client';
import type { PullResponse, PushRequest, SyncApi } from '../../api/sync';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';
import { countPending } from '../pending';
import { recordChange } from '../recordChange';
import { onSyncFinished, syncAfterChange, syncNow } from '../syncNow';

const LUIS = 3;
const ANA = 4;

const review = (id: string, studentId: number, cardId = 10) => ({
  review_id: id, student_id: studentId, card_id: cardId, occurred_at: '2026-11-20T10:00:00.000Z', source: 'review',
  rating: 3, applied_rating: 3, response_time_ms: 4000, new_stability: 7.5, new_difficulty: 5,
});
const streak = (studentId: number, days: number) => ({
  student_id: studentId, current_days: days, best_streak: days, last_activity_date: '2026-11-20', freezes_available: 1, last_freeze_date: null,
});

/** The real server's rule: what belongs to someone else than the token's owner is rejected. */
function server() {
  const pushed: { userId: number; body: PushRequest }[] = [];
  const pulls: { userId: number; since: string | null }[] = [];
  let answer: (userId: number) => PullResponse['tables'] = () => ({});
  const userOf = (token: string) => Number(token.replace('token-', ''));
  const api: SyncApi = {
    async push(token, body) {
      const userId = userOf(token);
      pushed.push({ userId, body });
      return {
        results: body.changes.map((c, i) =>
          (c.payload.student_id ?? c.payload.reporter_id ?? userId) === userId
            ? { id: c.id, status: 'applied' as const, ...(c.table === 'error_report' ? { serverId: i + 1 } : {}) }
            : { id: c.id, status: 'rejected' as const, reason: 'No puedes enviar datos de otra persona.' },
        ),
        conflicts: 0,
      };
    },
    async pull(token, since) {
      pulls.push({ userId: userOf(token), since });
      return { cursor: `c-${userOf(token)}`, tables: answer(userOf(token)) };
    },
  };
  return { api, pushed, pulls, answers: (next: typeof answer) => (answer = next) };
}

async function phone() {
  const { raw, db, all } = await openNodeDb();
  seedTwoInstitutions(raw);
  raw.exec("INSERT INTO app_user (user_id, email) VALUES (4, 'ana.torres@gmail.com')");
  const remote = server();
  /** Whose session is open; like the real one, it refuses calls made for another account. */
  const session = { userId: LUIS };
  const deps = (userId: number, api: SyncApi = remote.api) => ({
    db,
    api,
    userId,
    device: 'Android – Memora',
    call: async <T,>(fn: (token: string) => Promise<T>, forUser: number) => {
      if (forUser !== session.userId) throw new ApiError(401, 'SESSION_CHANGED', 'x');
      return fn(`token-${session.userId}`);
    },
  });
  const sync = (userId: number) => {
    session.userId = userId;
    return syncNow(deps(userId));
  };
  const queue = () => all<{ user_id: number; record_id: string }>('SELECT user_id, record_id FROM pending_change ORDER BY change_id');
  return { raw, db, all, remote, session, deps, sync, queue };
}

describe('two accounts on the same phone', () => {
  it('sends the changes of each account only with its own session, whatever the table', async () => {
    const { db, all, remote, sync, queue } = await phone();
    const write = (table: string, id: string | null, payload: Record<string, unknown>) => recordChange(db, table, id, 'insert', payload);
    await write('review_log', 'r1', review('r1', LUIS));
    await write('card_state', '3:10', { student_id: LUIS, card_id: 10, status: 'review', stability: 3, difficulty: 5 });
    await write('challenge', 'c1', { challenge_id: 'c1', student_id: LUIS, started_at: '2026-11-20T10:00:00', time_per_question_sec: 20 });
    await write('challenge_card', 'c1:10', { challenge_id: 'c1', card_id: 10, confirmed: true });
    await write('deck_subscription', '3:1', { student_id: LUIS, deck_id: 1 });
    await write('error_report', null, { card_id: 10, reporter_id: LUIS, reason: 'confusing' });
    await write('streak', '3', streak(LUIS, 5));
    await write('deck', 'draft-1', { author_id: LUIS, name: 'Borrador' });
    const mine = queue();
    expect(new Set(mine.map((p) => p.user_id))).toEqual(new Set([LUIS]));

    await write('review_log', 'r2', review('r2', ANA));
    await sync(ANA);
    expect(remote.pushed.map((p) => [p.userId, p.body.changes.map((c) => c.recordId)])).toEqual([[ANA, ['r2']]]);
    expect(queue()).toEqual(mine);
    expect(all('SELECT * FROM pending_change WHERE rejected_reason IS NOT NULL')).toEqual([]);

    remote.pushed.length = 0;
    await sync(LUIS);
    expect(remote.pushed.every((p) => p.userId === LUIS)).toBe(true);
    expect(remote.pushed.flatMap((p) => p.body.changes.map((c) => c.table))).toEqual([
      'review_log', 'card_state', 'challenge', 'challenge_card', 'deck_subscription', 'error_report', 'streak',
    ]);
    expect(queue()).toEqual([{ user_id: LUIS, record_id: 'draft-1' }]);
  });

  it('refuses a change that does not say whose it is', async () => {
    const { db, queue } = await phone();
    await expect(recordChange(db, 'deck', 'draft-1', 'insert', { name: 'Borrador' })).rejects.toThrow(/owner/);
    expect(queue()).toEqual([]);
  });

  it('counts only what the active account has to send', async () => {
    const { raw, db } = await phone();
    await recordChange(db, 'review_log', 'r1', 'insert', review('r1', LUIS));
    await recordChange(db, 'review_log', 'r2', 'insert', review('r2', LUIS));
    await recordChange(db, 'deck', 'draft-1', 'insert', { author_id: LUIS, name: 'Borrador' });
    raw.exec("UPDATE pending_change SET rejected_reason = 'motivo' WHERE record_id = 'r2'");
    expect(await countPending(db, LUIS)).toMatchObject({ total: 2, unsent: 1 });
    expect(await countPending(db, ANA)).toMatchObject({ total: 0, unsent: 0 });
  });

  it('the download of one account keeps what the other has not sent, also when it leaves their institution', async () => {
    const { raw, db, all, remote, sync, queue } = await phone();
    raw.exec("PRAGMA foreign_keys = OFF; INSERT INTO card_state (student_id, card_id, status) VALUES (4, 10, 'new'); PRAGMA foreign_keys = ON;");
    await recordChange(db, 'review_log', 'r1', 'insert', review('r1', LUIS));
    await recordChange(db, 'deck_subscription', '3:1', 'insert', { student_id: LUIS, deck_id: 1 });
    await recordChange(db, 'review_log', 'r2', 'insert', review('r2', ANA));
    const removed = (userId: number) => ({
      membership: [{ membership_id: 90 + userId, user_id: userId, institution_id: 1, area_id: null, role: 'student', status: 'removed', approved_by: null, created_at: '2026-09-14T08:00:00' }],
      institution: [], area: [], subject: [], deck: [], card: [], deck_subscription: [],
    });
    remote.answers(removed);

    await sync(ANA);
    expect(queue().map((p) => p.record_id)).toEqual(['r1', '3:1']);
    expect(all('SELECT review_id FROM review_log')).toEqual([{ review_id: 'r1' }]);
    expect(all('SELECT student_id FROM card_state WHERE card_id = 10')).toEqual([{ student_id: LUIS }]);
    expect(all('SELECT student_id, deck_id FROM deck_subscription')).toEqual([{ student_id: LUIS, deck_id: 1 }]);

    // Luis was removed too, and what the server rejects is discarded although the card is no longer on the phone.
    remote.api.push = async (_, body) => ({
      results: body.changes.map((c) => ({ id: c.id, status: 'rejected' as const, reason: 'Ese mazo ya no está disponible para ti.' })),
      conflicts: 0,
    });
    const outcome = await sync(LUIS);
    expect(queue()).toEqual([]);
    expect(outcome.notices).toContain(
      'Ya no perteneces a una de tus instituciones. Borramos sus datos de este teléfono y descartamos 1 cambio sin enviar.',
    );
  });

  it('a suspended institution discards only the changes of the account that syncs, and tells each one', async () => {
    const { db, remote, sync, queue } = await phone();
    await recordChange(db, 'review_log', 'r1', 'insert', review('r1', LUIS));
    remote.answers((userId) => ({
      institution: [{ institution_id: 1, name: 'UNERG', type: 'university', join_code: 'UNERGK26', status: 'suspended', created_by: 1 }],
      membership: [{ membership_id: 90 + userId, user_id: userId, institution_id: 1, role: 'student', status: 'active' }],
    }));
    const suspended = 'UNERG está suspendida: puedes consultar sus datos, pero no hacer cambios.';
    expect((await sync(ANA)).notices).toEqual([suspended]);
    expect(queue().map((p) => p.record_id)).toEqual(['r1']);

    remote.api.push = async (_, body) => ({
      results: body.changes.map((c) => ({ id: c.id, status: 'rejected' as const, reason: 'La institución está suspendida: no acepta cambios.' })),
      conflicts: 0,
    });
    expect((await sync(LUIS)).notices).toEqual([`${suspended} Descartamos 1 cambio sin enviar.`]);
    expect(queue()).toEqual([]);
  });

  it('each account asks for what is new since its own last download', async () => {
    const { remote, sync } = await phone();
    await sync(LUIS);
    await sync(ANA);
    await sync(LUIS);
    expect(remote.pulls).toEqual([
      { userId: LUIS, since: null },
      { userId: ANA, since: null },
      { userId: LUIS, since: 'c-3' },
    ]);
  });

  it('the number the server gives to a report never takes the place of one not sent', async () => {
    const { db, all, sync } = await phone();
    const report = (reporter_id: number) => recordChange(db, 'error_report', null, 'insert', { card_id: 10, reporter_id, reason: 'confusing' });
    await report(LUIS);
    await report(ANA);
    await report(ANA);
    expect(await sync(ANA)).toMatchObject({ result: 'success', sent: 2 });
    expect(all('SELECT reporter_id FROM error_report WHERE report_id > 0')).toEqual([{ reporter_id: ANA }, { reporter_id: ANA }]);
    expect(all('SELECT reporter_id FROM error_report WHERE report_id < 0')).toEqual([{ reporter_id: LUIS }]);
  });
});

describe('the session changes during a sync', () => {
  it('marks what was sent, sends nothing else with the new session and then syncs the new account', async () => {
    const { db, remote, session, deps, queue } = await phone();
    for (let i = 0; i < 201; i++) await recordChange(db, 'review_log', `r${i}`, 'insert', review(`r${i}`, LUIS));
    await recordChange(db, 'review_log', 'ana', 'insert', review('ana', ANA));
    const finished: number[] = [];
    const stop = onSyncFinished((_, userId) => finished.push(userId));

    // Ana signs in while the server answers the first batch of Luis.
    let ofAna: Promise<unknown> | null = null;
    const push = remote.api.push;
    const api: SyncApi = {
      ...remote.api,
      push: async (token, body) => {
        const response = await push(token, body);
        if (!ofAna) {
          session.userId = ANA;
          ofAna = Promise.all([syncNow(deps(ANA)), syncAfterChange(deps(ANA))]);
        }
        return response;
      },
    };
    expect(await syncNow(deps(LUIS, api))).toMatchObject({ result: 'partial', sent: 200, rejected: 0 });
    await ofAna;
    stop();

    expect(remote.pushed.map((p) => [p.userId, p.body.changes.length])).toEqual([[LUIS, 200], [ANA, 1]]);
    expect(queue()).toEqual([{ user_id: LUIS, record_id: 'r200' }]);
    expect(remote.pulls.every((p) => p.userId === ANA)).toBe(true);
    expect(finished).toEqual([LUIS, ANA]);
  });

  it('a sync of the previous account still waiting for its turn does not take the place of the new one', async () => {
    const { remote, session, deps } = await phone();
    const running = syncNow(deps(LUIS));
    const waiting = syncAfterChange(deps(LUIS));
    session.userId = ANA;
    const ofAna = await syncAfterChange(deps(ANA));
    expect(ofAna.result).toBe('success');
    await Promise.all([running, waiting]);
    expect(remote.pulls.at(-1)).toEqual({ userId: ANA, since: null });
  });
});
