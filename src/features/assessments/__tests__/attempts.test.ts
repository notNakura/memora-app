/**
 * @jest-environment node
 */
// Presenting an assessment over the real SQLite schema and the real sync engine; only the server is a double.
import { ApiError } from '../../../services/api/client';
import type { PullResponse, PushRequest, SyncApi } from '../../../services/api/sync';
import { syncNow } from '../../../services/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { addAssessment, seedSection } from '../__fixtures__/assessments';
import { readAssessments, withRetakes } from '../assessmentList';
import { clockText, timeLeft } from '../attemptClock';
import { readResults } from '../attemptResults';
import { recordReview } from '../../../services/review';
import { answerQuestion, openAttempt, pauseAttempt, resumeAttempt, settleAttempts, startAttempt } from '../attempts';
import { sendSectionAttempts } from '../leaveSection';

jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-sqlite', () => ({}));

const T0 = new Date('2026-12-20T15:00:00.000Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
let node: Awaited<ReturnType<typeof openNodeDb>>;
beforeEach(async () => {
  node = await openNodeDb();
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
});

async function start(seconds = 0, assessmentId = 1) {
  const result = await startAttempt(node.db, { studentId: 3, assessmentId, now: at(seconds) });
  if (!('attemptId' in result)) throw new Error(result.refused);
  const step = (s: number) => ({ studentId: 3, attemptId: result.attemptId, now: at(s) });
  return {
    id: result.attemptId,
    open: (s: number) => openAttempt(node.db, step(s)),
    answer: (s: number, question: number, option: number | null) => answerQuestion(node.db, step(s), question, option),
    pause: (s: number) => pauseAttempt(node.db, step(s)),
    resume: (s: number) => resumeAttempt(node.db, step(s)),
  };
}
const answers = () => node.all('SELECT question_id AS q, selected_option_id AS o, response_time_ms AS ms FROM answer ORDER BY question_id');
const attemptRow = () => node.all('SELECT finished_at, extra_time_sec, paused_at FROM attempt')[0];

const refuse = (reason: string) => (body: PushRequest) => body.changes.map((c) => ({ id: c.id, status: 'rejected' as const, reason }));
const accept = (body: PushRequest) => body.changes.map((c) => ({ id: c.id, status: 'applied' as const }));
function sync(answer: (body: PushRequest) => Awaited<ReturnType<SyncApi['push']>>['results'] = accept, tables: PullResponse['tables'] = {}) {
  const sent: PushRequest['changes'] = [];
  const api: SyncApi = {
    push: async (_token, body) => {
      sent.push(...body.changes);
      return { results: answer(body), conflicts: 0 };
    },
    pull: async () => ({ cursor: 'c', tables }),
  };
  return syncNow({ db: node.db, api, call: (fn) => fn('t'), userId: 3, device: 'Android' }).then((outcome) => ({ sent, outcome }));
}

it('asks the questions in order with the text of the teacher and the card kept for it, without telling the right one', async () => {
  addAssessment(node.raw, 1);
  node.raw.exec("UPDATE question SET prompt_override = 'Texto del profesor' WHERE question_id = 101");
  const attempt = await start();
  const first = await attempt.open(1);
  expect(first).toMatchObject({ answered: 0, total: 3, question: { questionId: 101, prompt: 'Texto del profesor' } });
  expect(first!.question!.options.map((o) => o.id).sort()).toEqual([101, 102, 103, 104]);
  expect(JSON.stringify(first)).not.toMatch(/correct/i);
  // The same order when it is opened again.
  expect((await attempt.open(2))!.question).toEqual(first!.question);
  // Card 11 is inactive.
  expect((await attempt.answer(5, 101, 102))!.question).toMatchObject({ questionId: 102, prompt: 'Pregunta 11' });
});

it('sends the start, the answers and the end in that order, once, and a retry does not repeat them', async () => {
  addAssessment(node.raw, 1);
  const attempt = await start();
  expect(await start(1)).toMatchObject({ id: attempt.id });
  await attempt.answer(4, 101, 101);
  // Double tap: the same question again saves nothing.
  expect(await attempt.answer(4.2, 101, 102)).toMatchObject({ answered: 1, question: { questionId: 102 } });
  await attempt.answer(9, 102, 112);
  expect(await attempt.answer(15, 103, 121)).toMatchObject({ isFinished: true, question: null });
  await attempt.answer(16, 103, 122);

  const offline = await sync(() => {
    throw new ApiError(0, 'NETWORK', 'x');
  });
  const { sent } = await sync();
  expect(sent).toEqual(offline.sent);
  expect(sent.map((c) => [c.table, c.op])).toEqual([['attempt', 'insert'], ['answer', 'insert'], ['answer', 'insert'], ['answer', 'insert'], ['attempt', 'update']]);
  expect(sent[0].payload).toEqual({ attempt_id: attempt.id, assessment_id: 1, student_id: 3, attempt_number: 1, started_at: T0.toISOString() });
  expect(sent[2].payload).toMatchObject({ attempt_id: attempt.id, question_id: 102, selected_option_id: 112, response_time_ms: 5000 });
  expect(sent[4].payload).toEqual({ attempt_id: attempt.id, finished_at: at(15).toISOString() });
  expect((await sync()).sent).toEqual([]);
  // The reviews and the plan are made by the server.
  expect(node.all('SELECT * FROM review_log')).toEqual([]);
  expect((await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(20) }))[0].phase).toBe('presented');
});

it('keeps its place and its clock with the application closed; each question whose time ran out is not answered', async () => {
  addAssessment(node.raw, 1, { questionSec: 60 });
  const attempt = await start();
  await attempt.answer(20, 101, 101);
  expect(timeLeft((await attempt.open(50))!.clock, at(50))).toEqual({ totalMs: 1_150_000, questionMs: 30_000 });
  // Opened again 80 seconds after the second one started: the third has been running for 20.
  const back = await attempt.open(100);
  expect(back!.question!.questionId).toBe(103);
  expect(timeLeft(back!.clock, at(100)).questionMs).toBe(40_000);
  expect(answers()).toEqual([{ q: 101, o: 101, ms: 20_000 }, { q: 102, o: null, ms: 60_000 }]);
  // An answer that arrives late does not count.
  expect(await attempt.answer(141, 103, 121)).toMatchObject({ isFinished: true });
  expect(answers()[2]).toEqual({ q: 103, o: null, ms: 60_000 });
  expect(attemptRow().finished_at).toBe(at(140).toISOString());
});

it('ends at the moment the total time ran out, even after the closing date and without opening it', async () => {
  addAssessment(node.raw, 1, { totalMin: 10, closesAt: '2026-12-20T15:05:00' });
  const attempt = await start(299);
  await attempt.answer(320, 101, 101);
  expect(await settleAttempts(node.db, 3, at(890))).toBe(false);
  expect(await settleAttempts(node.db, 3, at(5000))).toBe(true);
  expect(attemptRow().finished_at).toBe(at(899).toISOString());
  expect(answers()).toHaveLength(1);
});

it('only a pause stops the clock, also with the application closed, and it is recorded as extra time', async () => {
  addAssessment(node.raw, 1, { totalMin: 1, questionSec: 30 });
  const attempt = await start();
  await attempt.answer(10, 101, 101);
  await attempt.pause(20);
  expect(await settleAttempts(node.db, 3, at(9000))).toBe(false);
  // Neither the pause nor an answer made in it reach the server or the question.
  expect(await attempt.answer(9000, 102, 111)).toMatchObject({ answered: 1 });
  expect((await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(9000) }))[0]).toMatchObject({ phase: 'in_progress', isPaused: true });
  const back = await attempt.resume(9020.4);
  expect(attemptRow()).toMatchObject({ extra_time_sec: 9001, paused_at: null });
  expect(timeLeft(back!.clock, at(9021))).toEqual({ totalMs: 40_000, questionMs: 20_000 });
  await attempt.pause(9022);
  await attempt.resume(9032);
  expect(attemptRow().extra_time_sec).toBe(9011);
  const { sent } = await sync();
  expect(sent.filter((c) => c.op === 'update').map((c) => c.payload)).toEqual([
    { attempt_id: attempt.id, extra_time_sec: 9001 }, { attempt_id: attempt.id, extra_time_sec: 9011 },
  ]);
});

it('does not start before the opening, from the closing on, without questions or in a suspended institution', async () => {
  addAssessment(node.raw, 1, { opensAt: '2026-12-20T15:00:10', closesAt: '2026-12-20T15:00:20' });
  addAssessment(node.raw, 2, {}, []);
  await expect(start(9)).rejects.toThrow('upcoming');
  await expect(start(20)).rejects.toThrow('closed');
  await expect(start(9, 2)).rejects.toThrow('unavailable');
  node.raw.exec("INSERT INTO assessment_exception (assessment_id, student_id, granted_by, new_closes_at, reason) VALUES (1, 3, 2, '2026-12-20T15:01:00', 'x')");
  node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await expect(start(30)).rejects.toThrow(/suspendida/);
  expect(node.all('SELECT * FROM attempt')).toEqual([]);
  node.raw.exec("UPDATE institution SET status = 'active'");
  expect((await start(30)).id).toBeTruthy();
});

it('an attempt the server refused does not count: it says why and can start again', async () => {
  addAssessment(node.raw, 1);
  const refused = await start();
  await refused.answer(5, 101, 101);
  await sync(refuse('La evaluación todavía no había abierto cuando empezaste el intento.'));
  expect(await refused.open(6)).toMatchObject({ refusal: expect.stringMatching(/no había abierto/) });
  const [shown] = await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(6) });
  expect(shown).toMatchObject({ phase: 'open', refusal: expect.stringMatching(/no había abierto/) });
  const again = await start(10);
  expect(again.id).not.toBe(refused.id);
  expect(answers()).toEqual([]);
  expect((await sync()).sent.map((c) => c.recordId)).toEqual([again.id]);
});

it('the attempt another phone presented first replaces the one of this phone, and the sync goes on', async () => {
  addAssessment(node.raw, 1);
  const mine = await start();
  await mine.answer(5, 101, 101);
  const other = { attempt_id: 'other', assessment_id: 1, student_id: 3, attempt_number: 1, started_at: '2026-12-20T14:00:00', finished_at: null, extra_time_sec: 0 };
  // Only the tables that arrive are touched here, so the rest of the phone stays.
  const { outcome } = await sync(refuse('Ese intento ya se había registrado.'), { attempt: [other] });
  expect(outcome.error).toBeUndefined();
  expect(outcome.notices).toEqual([expect.stringMatching(/Evaluación 1 en otro teléfono.* Termínala allí\.$/)]);
  expect(node.all('SELECT attempt_id FROM attempt')).toEqual([{ attempt_id: 'other' }]);
  expect(node.all("SELECT 1 FROM pending_change WHERE table_name IN ('attempt', 'answer')")).toEqual([]);
  expect(await mine.open(6)).toBeNull();
  // The one in progress on the other phone is not ended from here: its answers may not have arrived.
  expect(await settleAttempts(node.db, 3, at(90_000))).toBe(false);
});

it.each([
  ['its total time ran out', { totalMin: 10 }],
  ['the time of its questions ran out', { totalMin: null, questionSec: 60 }],
])('an attempt of another phone is neither answered nor ended from this one, although %s', async (_case, limits) => {
  addAssessment(node.raw, 1, limits);
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('other', 1, 3, '2026-12-20T15:00:00')");
  const step = { studentId: 3, attemptId: 'other', now: at(9000) };
  for (const now of [at(5), at(9000)]) {
    expect(await start(5)).toMatchObject({ id: 'other' });
    await openAttempt(node.db, { ...step, now });
    await answerQuestion(node.db, { ...step, now }, 101, 101);
    await pauseAttempt(node.db, { ...step, now });
    await resumeAttempt(node.db, { ...step, now });
  }
  expect(await settleAttempts(node.db, 3, at(9000))).toBe(false);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
  expect(answers()).toEqual([]);
  expect(attemptRow()).toEqual({ finished_at: null, extra_time_sec: 0, paused_at: null });
  expect(await openAttempt(node.db, step)).toMatchObject({ isFinished: false, startedHere: false, question: null });
  expect((await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(9000) }))[0]).toMatchObject({ phase: 'in_progress', isElsewhere: true });
});

it('an attempt of a suspended institution is not written, and goes on when the institution comes back', async () => {
  addAssessment(node.raw, 1, { totalMin: 10 });
  const attempt = await start();
  await attempt.answer(5, 101, 101);
  await sync();
  node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  expect(await settleAttempts(node.db, 3, at(5000))).toBe(false);
  expect(await attempt.open(5000)).toMatchObject({ isFinished: false, isSuspended: true, question: null });
  expect(await attempt.answer(10, 102, 111)).toMatchObject({ answered: 1 });
  expect(await attempt.pause(10)).toMatchObject({ clock: { pausedAt: null } });
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
  node.raw.exec("UPDATE institution SET status = 'active'");
  expect(await attempt.open(20)).toMatchObject({ isFinished: false, question: { questionId: 102 } });
  expect(await settleAttempts(node.db, 3, at(5000))).toBe(true);
  expect(attemptRow().finished_at).toBe(at(600).toISOString());
});

it('a start that never reached the server because of a suspension is not presented: it can start again', async () => {
  addAssessment(node.raw, 1, { totalMin: 10 });
  const lost = await start();
  await lost.answer(5, 101, 101);
  const institutions = (status: string) => ({
    institution: [
      { institution_id: 1, name: 'UNERG', type: 'university', join_code: 'UNERGK26', status, created_by: 1 },
      { institution_id: 2, name: 'Academia Llanos', type: 'course', join_code: 'LLANS7K9', status: 'active', created_by: 2 },
    ],
  });
  const { outcome } = await sync(refuse('La institución está suspendida: no acepta cambios.'), institutions('suspended'));
  expect(outcome.error).toBeUndefined();
  expect(outcome.notices).toEqual([expect.stringMatching(/UNERG está suspendida.*Descartamos 2 cambios/)]);
  await sync(accept, institutions('active'));
  expect(await settleAttempts(node.db, 3, at(5000))).toBe(false);
  expect((await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(5000) }))[0]).toMatchObject({ phase: 'open', refusal: null });
  expect(answers()).toEqual([]);
  const again = await start(5000);
  expect(again.id).not.toBe(lost.id);
  expect((await sync()).sent.map((c) => [c.op, c.recordId])).toEqual([['insert', again.id]]);
});

it('what is answered while a suspension arrives is kept, and sent when the institution comes back', async () => {
  addAssessment(node.raw, 1, { closesAt: '2099-01-01T00:00:00' });
  const attempt = await start();
  await attempt.answer(5, 101, 101);
  const institution = (status: string) => ({ institution: [{ institution_id: 1, name: 'UNERG', type: 'university', join_code: 'UNERGK26', status, created_by: 1 }] });
  const sent: PushRequest['changes'] = [];
  const run = (status: string, whilePulling = async () => {}) => {
    const api: SyncApi = {
      push: async (_token, body) => {
        sent.push(...body.changes);
        return { results: accept(body), conflicts: 0 };
      },
      pull: async () => {
        await whilePulling();
        return { cursor: 'c', tables: institution(status) };
      },
    };
    return syncNow({ db: node.db, api, call: (fn) => fn('t'), userId: 3, device: 'Android' });
  };
  // The start and the first answer have arrived; the others and the end are saved before the download does.
  const outcome = await run('suspended', async () => {
    for (const question of [102, 103]) await attempt.answer(9, question, null);
    await recordReview(node.db, { studentId: 3, cardId: 12, now: at(10), rating: 3, responseTimeMs: 4000 });
  });
  expect(outcome.notices).toEqual([expect.stringMatching(/Descartamos \d cambios?/)]);
  const waiting = () => node.all('SELECT table_name AS t, operation AS op FROM pending_change ORDER BY change_id');
  const kept = [{ t: 'answer', op: 'insert' }, { t: 'answer', op: 'insert' }, { t: 'attempt', op: 'update' }];
  expect(waiting()).toEqual(kept);

  sent.length = 0;
  expect((await run('suspended')).notices).toEqual([]);
  expect(waiting()).toEqual(kept);
  // They do not keep the person in the section: the server already has the attempt.
  await expect(sendSectionAttempts(node.db, 3, 7)).resolves.toBeUndefined();
  // The run that finds out that it came back asks for the one that sends them.
  expect(await run('active')).toMatchObject({ result: 'success', retry: true, unsent: true });
  expect(sent).toEqual([]);
  expect((await run('active')).retry).toBeUndefined();
  expect(sent.map((c) => [c.table, c.op, c.payload.question_id])).toEqual([['answer', 'insert', 102], ['answer', 'insert', 103], ['attempt', 'update', undefined]]);
  expect(waiting()).toEqual([]);
});

it('before leaving a section it ends what must end and sends it, or does not let the person leave', async () => {
  const leave = (section = 7) => sendSectionAttempts(node.db, 3, section);
  addAssessment(node.raw, 1, { closesAt: '2099-01-01T00:00:00' });
  jest.useFakeTimers({ now: at(5), doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  const attempt = await start();
  await expect(leave()).rejects.toThrow(/en curso/);
  await expect(leave(8)).resolves.toBeUndefined();

  for (const question of [101, 102, 103]) await attempt.answer(4, question, null);
  await expect(leave()).rejects.toThrow(/No pudimos enviar/);
  const unregister = registerSyncRunner(sync);
  await expect(leave()).resolves.toBeUndefined();
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
  unregister();
  jest.useRealTimers();
});

it('before leaving a section it tells about an assessment in progress on another phone, which the last sync may not have brought', async () => {
  addAssessment(node.raw, 1, { title: 'Unidad 2' });
  const other = { attempt_id: 'other', assessment_id: 1, student_id: 3, attempt_number: 1, started_at: '2026-12-20T14:00:00', finished_at: null, extra_time_sec: 0 };
  const run = jest.fn(() => sync(accept, { attempt: [other] }));
  const unregister = registerSyncRunner(run);
  await expect(sendSectionAttempts(node.db, 3, 7)).rejects.toMatchObject({ code: 'ATTEMPT_ELSEWHERE', message: expect.stringMatching(/otro teléfono: Unidad 2\./) });
  await expect(sendSectionAttempts(node.db, 3, 7, true)).resolves.toBeUndefined();
  expect(run).toHaveBeenCalledTimes(1);
  await expect(sendSectionAttempts(node.db, 3, 8)).resolves.toBeUndefined();
  unregister();
});

it('before leaving a section it does not wait for a slow server for ever', async () => {
  const unregister = registerSyncRunner(() => new Promise(() => undefined));
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  const settled = jest.fn();
  const leaving = sendSectionAttempts(node.db, 3, 7).then(settled);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  jest.advanceTimersByTime(20_000);
  await leaving;
  expect(settled).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
  unregister();
});

it('an attempt that cannot be ended does not keep the person in the section', async () => {
  addAssessment(node.raw, 1, { closesAt: '2026-12-20T15:00:10', totalMin: null });
  await start();
  await sync(refuse('La evaluación ya había cerrado cuando empezaste el intento.'));
  await expect(sendSectionAttempts(node.db, 3, 7)).resolves.toBeUndefined();

  addAssessment(node.raw, 2, { totalMin: null });
  await start(0, 2);
  await sync();
  await expect(sendSectionAttempts(node.db, 3, 7)).rejects.toThrow(/en curso/);
  node.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await expect(sendSectionAttempts(node.db, 3, 7)).resolves.toBeUndefined();
});

it('makes the plan and the second attempt offline, and sends everything in the order the server needs', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  const first = await start();
  await first.answer(5, 101, 101);
  await first.answer(9, 102, 122);
  // Before the plan is done there is no second attempt: the first one is shown.
  expect(await start(10)).toMatchObject({ id: first.id });
  await recordReview(node.db, { studentId: 3, cardId: 12, now: at(60), rating: 3, responseTimeMs: 4000, source: 'reinforcement' });
  const evaluar = async (seconds: number) => {
    const scope = { userId: 3, institutionId: 1, now: at(seconds) };
    return withRetakes(await readAssessments(node.db, scope), await readResults(node.db, scope))[0];
  };
  expect(await evaluar(61)).toMatchObject({ phase: 'open', isRetake: true });
  const second = await start(70);
  expect(second.id).not.toBe(first.id);
  expect(await start(71)).toMatchObject({ id: second.id });
  expect(await evaluar(72)).toMatchObject({ phase: 'in_progress', isRetake: false });
  await second.answer(75, 101, 101);
  await second.answer(79, 102, 121);
  expect(await start(80)).toMatchObject({ id: second.id });
  const { sent } = await sync();
  expect(sent.filter((c) => c.table !== 'streak').map((c) => [c.table, c.op])).toEqual([
    ...[['attempt', 'insert'], ['answer', 'insert'], ['answer', 'insert'], ['attempt', 'update'], ['review_log', 'insert'], ['card_state', 'insert']],
    ...[['attempt', 'insert'], ['answer', 'insert'], ['answer', 'insert'], ['attempt', 'update']],
  ]);
  expect(sent.filter((c) => c.table === 'attempt' && c.op === 'insert').map((c) => c.payload.attempt_number)).toEqual([1, 2]);
});

it('a second attempt the server refused can start again, and the first one stays', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  node.raw.exec('UPDATE assessment SET creates_plan = 0');
  const first = await start();
  for (const [question, option] of [[101, 102], [102, 122]]) await first.answer(5, question, option);
  await sync();
  const refused = await start(10);
  await sync(refuse('Todavía no tienes un segundo intento en esta evaluación.'));
  const [shown] = await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(11) });
  expect(shown).toMatchObject({ phase: 'presented', refusal: expect.stringMatching(/segundo intento/) });
  const again = await start(12);
  expect(node.all('SELECT attempt_id, attempt_number AS n FROM attempt ORDER BY n')).toEqual([{ attempt_id: first.id, n: 1 }, { attempt_id: again.id, n: 2 }]);
  expect(again.id).not.toBe(refused.id);
});

it('when the server refuses both attempts, it starts again from the first', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  node.raw.exec('UPDATE assessment SET creates_plan = 0');
  const first = await start();
  for (const question of [101, 102]) await first.answer(5, question, null);
  await start(10);
  await sync(refuse('La evaluación todavía no había abierto cuando empezaste el intento.'));
  expect((await readAssessments(node.db, { userId: 3, institutionId: 1, now: at(11) }))[0]).toMatchObject({ phase: 'open', refusal: expect.any(String) });
  const again = await start(12);
  expect(node.all('SELECT attempt_id, attempt_number AS n FROM attempt')).toEqual([{ attempt_id: again.id, n: 1 }]);
});

it('writes the clock', () => {
  expect([872_000, 59_001, 0, 3_900_000].map(clockText)).toEqual(['14:32', '1:00', '0:00', '1:05:00']);
});

const voided = (id: string) => ({ attempt_id: id, assessment_id: 1, attempt_number: 1 });
const VOIDED = 'Este intento se anuló en tu sección y ya no cuenta.';

it('a voided attempt leaves the phone with what it had to send, is told once, and the reviews stay', async () => {
  addAssessment(node.raw, 1);
  addAssessment(node.raw, 2);
  const lost = await start();
  const other = await start(1, 2);
  await sync();
  await lost.answer(5, 101, 102);
  await other.answer(6, 201, 102);
  await recordReview(node.db, { studentId: 3, cardId: 12, now: at(60), rating: 3, responseTimeMs: 4000, source: 'review' });
  const { sent, outcome } = await sync(
    (body) => body.changes.map((c) => (c.recordId.startsWith(lost.id) ? { id: c.id, status: 'rejected' as const, reason: VOIDED } : { id: c.id, status: 'applied' as const })),
    { voided_attempt: [voided(lost.id)] },
  );
  expect(sent.map((c) => c.table)).toContain('review_log');
  expect(outcome).toMatchObject({ voidedAttempts: [lost.id], notices: [expect.stringMatching(/^Se anuló tu intento de Evaluación 1 .*repasos siguen guardados/)] });
  expect(outcome.error).toBeUndefined();
  expect(node.all('SELECT attempt_id FROM attempt')).toEqual([{ attempt_id: other.id }]);
  expect(answers()).toEqual([expect.objectContaining({ q: 201 })]);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
  expect(node.all('SELECT card_id, is_synced FROM review_log')).toEqual([{ card_id: 12, is_synced: 1 }]);
  expect(await lost.answer(70, 102, 111)).toBeNull();
  expect(answers()).toHaveLength(1);

  // The server repeats it in every download: neither told again nor in the way of the next attempt.
  const next = await start(80);
  expect(next.id).not.toBe(lost.id);
  const again = await sync(accept, { voided_attempt: [voided(lost.id)] });
  expect(again.sent.map((c) => c.recordId)).toEqual([next.id]);
  expect(again.outcome.notices).toEqual([]);
  expect((await next.open(81))?.canGoOn).toBe(true);
});

it('the new attempt of another phone comes with the voided one and takes its place, whatever the order', async () => {
  addAssessment(node.raw, 1);
  const lost = await start();
  await lost.answer(5, 101, 102);
  const next = { attempt_id: 'next', assessment_id: 1, student_id: 3, attempt_number: 1, started_at: '2026-12-20T15:10:00', finished_at: null, extra_time_sec: 0 };
  const { outcome } = await sync(refuse(VOIDED), { attempt: [next], voided_attempt: [voided(lost.id)] });
  expect(outcome.notices).toEqual([expect.stringMatching(/^Se anuló tu intento/)]);
  expect(node.all('SELECT attempt_id FROM attempt')).toEqual([{ attempt_id: 'next' }]);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('an attempt ended without a connection goes with its plan and its second one; the reviews of the plan stay, as on the server', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  const lost = await start();
  await lost.answer(5, 101, 101);
  await lost.answer(9, 102, 122);
  await recordReview(node.db, { studentId: 3, cardId: 12, now: at(60), rating: 3, responseTimeMs: 4000, source: 'reinforcement' });
  const second = await start(70);
  const scope = { userId: 3, institutionId: 1, now: at(80) };
  expect((await readResults(node.db, scope))[0].plan).toMatchObject({ done: 1, total: 1 });
  // It is not in the list: the server only refuses it.
  const { outcome } = await sync(
    (body) => body.changes.map((c) => (/^(attempt|answer)$/.test(c.table) ? { id: c.id, status: 'rejected' as const, reason: VOIDED } : { id: c.id, status: 'applied' as const })),
    { voided_attempt: [voided(lost.id)], reinforcement_plan: [], plan_card: [] },
  );
  expect(outcome.notices).toHaveLength(1);
  expect(await second.open(81)).toBeNull();
  for (const table of ['attempt', 'answer', 'reinforcement_plan', 'plan_card', 'pending_change']) expect(node.all(`SELECT * FROM ${table}`)).toEqual([]);
  expect(await readResults(node.db, scope)).toEqual([]);
  expect((await readAssessments(node.db, scope))[0]).toMatchObject({ phase: 'open', refusal: null });
  expect(node.all('SELECT card_id, source, is_synced FROM review_log')).toEqual([{ card_id: 12, source: 'reinforcement', is_synced: 1 }]);
});

it('the two attempts of the new phone stay when the lost one had also made two', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  node.raw.exec('UPDATE assessment SET creates_plan = 0');
  const lost = await start();
  for (const question of [101, 102]) await lost.answer(5, question, null);
  await start(10);
  const row = { assessment_id: 1, student_id: 3, started_at: '2026-12-20T16:00:00', finished_at: '2026-12-20T16:10:00', extra_time_sec: 0 };
  const attempt = [{ ...row, attempt_id: 'first', attempt_number: 1, mastery_pct: 50 }, { ...row, attempt_id: 'second', attempt_number: 2, mastery_pct: 100 }];
  const twice = { attempt, voided_attempt: [voided(lost.id)] };
  expect((await sync(refuse(VOIDED), twice)).outcome.notices).toEqual([expect.stringMatching(/^Se anuló tu intento/)]);
  expect((await sync(accept, twice)).outcome.notices).toEqual([]);
  expect(node.all('SELECT attempt_id FROM attempt ORDER BY attempt_number')).toEqual([{ attempt_id: 'first' }, { attempt_id: 'second' }]);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('the second attempt that the server accepted from the lost phone stays, with its answers', async () => {
  addAssessment(node.raw, 1, {}, [10, 12]);
  node.raw.exec('UPDATE assessment SET creates_plan = 0');
  const lost = await start();
  for (const question of [101, 102]) await lost.answer(5, question, null);
  // Meanwhile the first was voided and presented again on another phone, before this second one started.
  const second = await start(10);
  await second.answer(12, 101, 101);
  const row = { assessment_id: 1, student_id: 3, extra_time_sec: 0 };
  const attempt = [
    { ...row, attempt_id: 'next', attempt_number: 1, started_at: '2026-12-20T14:50:00', finished_at: '2026-12-20T14:55:00', mastery_pct: 50 },
    { ...row, attempt_id: second.id, attempt_number: 2, started_at: '2026-12-20T15:00:10', finished_at: null },
  ];
  const { outcome } = await sync(
    (body) => body.changes.map((c) => (c.recordId.startsWith(lost.id) ? { id: c.id, status: 'rejected' as const, reason: VOIDED } : { id: c.id, status: 'applied' as const })),
    { attempt, voided_attempt: [voided(lost.id)] },
  );
  expect(outcome.notices).toEqual([expect.stringMatching(/^Se anuló tu intento/)]);
  expect(node.all('SELECT attempt_id FROM attempt ORDER BY attempt_number')).toEqual([{ attempt_id: 'next' }, { attempt_id: second.id }]);
  expect(answers()).toEqual([expect.objectContaining({ q: 101 })]);
  expect((await second.open(13))?.canGoOn).toBe(true);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('the attempt of another account of the phone is not discarded', async () => {
  addAssessment(node.raw, 1);
  node.raw.exec("PRAGMA foreign_keys = OFF; INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('theirs', 1, 4, '2026-12-20T15:00:00')");
  const { outcome } = await sync(accept, { voided_attempt: [voided('theirs')] });
  expect(outcome.notices).toEqual([]);
  expect(node.all('SELECT attempt_id FROM attempt')).toEqual([{ attempt_id: 'theirs' }]);
});
