/**
 * @jest-environment node
 */
// The option marked when the time runs out is the answer (memora-app#150), and what was failed is shown only when the
// server says so. Over the real SQLite schema and the real sync engine; only the server is a double.
import type { PullResponse, PushRequest, SyncApi } from '../../../services/api/sync';
import { syncNow } from '../../../services/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { addAssessment, seedSection } from '../__fixtures__/assessments';
import { FAILED_WAIT, timeOutText, timeOverText } from '../assessmentTexts';
import { readResults } from '../attemptResults';
import { answerQuestion, markOption, openAttempt, pauseAttempt, resumeAttempt, settleAttempts, startAttempt } from '../attempts';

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

async function start(fields: Parameters<typeof addAssessment>[2], seconds = 0) {
  addAssessment(node.raw, 1, fields);
  const result = await startAttempt(node.db, { studentId: 3, assessmentId: 1, now: at(seconds) });
  if (!('attemptId' in result)) throw new Error(result.refused);
  const step = (s: number) => ({ studentId: 3, attemptId: result.attemptId, now: at(s) });
  return {
    id: result.attemptId,
    open: (s: number) => openAttempt(node.db, step(s)),
    mark: (s: number, question: number, option: number) => markOption(node.db, step(s), question, option),
    answer: (s: number, question: number, option: number | null) => answerQuestion(node.db, step(s), question, option),
    pause: (s: number) => pauseAttempt(node.db, step(s)),
    resume: (s: number) => resumeAttempt(node.db, step(s)),
  };
}
const answers = () => node.all('SELECT question_id AS q, selected_option_id AS o, is_correct AS ok, response_time_ms AS ms FROM answer ORDER BY question_id');
const finishedAt = () => node.all<{ finished_at: string | null }>('SELECT finished_at FROM attempt')[0].finished_at;
const result = async (seconds = 5000) => (await readResults(node.db, { userId: 3, institutionId: 1, now: at(seconds) }))[0];

function sync(tables: PullResponse['tables'] = {}) {
  const sent: PushRequest['changes'] = [];
  const api: SyncApi = {
    push: async (_token, body) => {
      sent.push(...body.changes);
      return { results: body.changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 };
    },
    pull: async () => ({ cursor: 'c', tables }),
  };
  return syncNow({ db: node.db, api, call: (fn) => fn('t'), userId: 3, device: 'Android' }).then(() => sent);
}

describe('the option marked when the time runs out', () => {
  it('is the answer of the question, and the next one starts then without a mark', async () => {
    const attempt = await start({ questionSec: 60 });
    await attempt.mark(10, 101, 102);
    await attempt.mark(30, 101, 101); // changed their mind
    expect(await attempt.open(59.9)).toMatchObject({ answered: 0, question: { questionId: 101, marked: 101 } });
    expect(await attempt.open(75)).toMatchObject({ answered: 1, lastHadOption: true, question: { questionId: 102, marked: null } });
    expect(answers()).toEqual([{ q: 101, o: 101, ok: 1, ms: 60_000 }]);
    // Nothing marked in the second one: it is failed, as before.
    expect(await attempt.open(121)).toMatchObject({ answered: 2, lastHadOption: false });
    expect(answers()[1]).toEqual({ q: 102, o: null, ok: 0, ms: 60_000 });
  });

  it('is the last answer when the total time runs out, at that exact moment and with the application closed', async () => {
    const attempt = await start({ totalMin: 10 });
    await attempt.answer(20, 101, 101);
    await attempt.mark(599, 102, 111);
    // Hours later, without a connection and without opening the assessment.
    expect(await settleAttempts(node.db, 3, at(9000))).toBe(true);
    expect(finishedAt()).toBe(at(600).toISOString());
    expect(answers()).toEqual([{ q: 101, o: 101, ok: 1, ms: 20_000 }, { q: 102, o: 111, ok: 1, ms: 580_000 }]);
    expect(await result(9000)).toMatchObject({ masteryPct: 66.67, cards: { right: 2, failed: 1 }, timeOut: { total: true, lastMarked: true, unanswered: 1 } });
    // The server receives a normal answer before the end, which is what it grades.
    const sent = await sync();
    expect(sent.map((c) => c.table)).toEqual(['attempt', 'answer', 'answer', 'attempt']);
    expect(sent[2].payload).toEqual({ attempt_id: attempt.id, question_id: 102, selected_option_id: 111, is_correct: true, response_time_ms: 580_000 });
    expect(sent[3].payload).toEqual({ attempt_id: attempt.id, finished_at: at(600).toISOString() });
  });

  it('counts in the last question too, which leaves nothing without an answer', async () => {
    const attempt = await start({ totalMin: 1 });
    await attempt.answer(10, 101, 101);
    await attempt.answer(20, 102, 111);
    await attempt.mark(50, 103, 122);
    expect(await attempt.open(61)).toMatchObject({ isFinished: true, answered: 3 });
    expect(finishedAt()).toBe(at(60).toISOString());
    const { timeOut } = await result();
    expect(timeOut).toEqual({ total: true, unanswered: 0, failed: 0, marked: 0, lastMarked: true });
    expect(timeOutText(timeOut)).toBe('Se acabó el tiempo. Contó la opción que tenías marcada.');
  });

  it('does not change once the time is over, nor in a pause, another question or an assessment that ended', async () => {
    const attempt = await start({ questionSec: 60, totalMin: 2 });
    await attempt.mark(10, 101, 102);
    await attempt.mark(60, 101, 101); // the time is over: too late, even before the clock on screen says so
    expect(answers()).toEqual([]);
    await attempt.open(61);
    expect(answers()).toEqual([{ q: 101, o: 102, ok: 0, ms: 60_000 }]);
    await attempt.mark(62, 101, 101);
    await attempt.pause(70);
    await attempt.mark(75, 102, 111);
    expect(await attempt.resume(80)).toMatchObject({ question: { questionId: 102, marked: null } });
    // 130 s with a pause of 10: the total is over, and nothing is written after it.
    await attempt.mark(130, 102, 111);
    expect(await attempt.open(131)).toMatchObject({ isFinished: true, answered: 1 });
    await attempt.mark(132, 102, 111);
    expect(await attempt.answer(133, 102, 111)).toMatchObject({ answered: 1 });
  });

  it('is still marked after a pause or opening the application again, also without a time limit', async () => {
    const attempt = await start({ totalMin: null });
    await attempt.mark(10, 101, 103);
    await attempt.pause(20);
    expect(await attempt.resume(9000)).toMatchObject({ answered: 0, question: { marked: 103 } });
    expect(await settleAttempts(node.db, 3, at(99_000))).toBe(false);
  });

  it('follows the extra time and the time factor of the person', async () => {
    const attempt = await start({ questionSec: 60, totalMin: null });
    await attempt.mark(10, 101, 101);
    // 60 s x 1.5 and a third of 30 s: 100 s for each question. It arrives while the application is closed.
    node.raw.exec(`UPDATE app_user SET time_factor = 1.5 WHERE user_id = 3;
      INSERT INTO assessment_exception (assessment_id, student_id, granted_by, extra_time_sec, reason) VALUES (1, 3, 2, 30, 'Reposo')`);
    expect(await attempt.open(99)).toMatchObject({ answered: 0, question: { marked: 101 } });
    await attempt.open(101);
    expect(answers()).toEqual([{ q: 101, o: 101, ok: 1, ms: 100_000 }]);
  });

  it('is told in the next question and in the results', async () => {
    const attempt = await start({ questionSec: 60, totalMin: null });
    await attempt.mark(10, 101, 101);
    await attempt.open(200);
    const { timeOut } = await result();
    expect(timeOutText(timeOut)).toBe(
      'Se acabó el tiempo en 1 pregunta: contó la opción que tenías marcada. Se acabó el tiempo en 2 preguntas sin opción marcada: cuentan como falladas.',
    );
    expect(timeOverText(1, true)).toMatch(/contó la opción que tenías marcada/);
    expect(timeOverText(1, false)).toMatch(/sin ninguna opción marcada: cuenta como fallada/);
    expect(timeOverText(3, false)).toMatch(/^Se acabó el tiempo en 3 preguntas/);
  });
});

describe('what was failed', () => {
  /** First question right, second one wrong and third one without an answer. */
  const present = async () => {
    const attempt = await start({ totalMin: 1 });
    await attempt.answer(10, 101, 101);
    await attempt.answer(20, 102, 112);
    await attempt.open(61);
    return attempt.id;
  };
  const snapshot = (attemptId: string) => ({
    attempt: node.all('SELECT * FROM attempt').map((row) => ({ ...row, mastery_pct: 33.33 })) as Record<string, unknown>[],
    failed_question: [
      { attempt_id: attemptId, question_id: 102, selected_option_id: 112 },
      { attempt_id: attemptId, question_id: 103, selected_option_id: null },
    ],
  });

  it('is not shown until the server sends it, and says why', async () => {
    const id = await present();
    node.raw.exec("UPDATE question SET prompt_override = 'Texto del profesor' WHERE question_id = 102");
    expect(await result(100)).toMatchObject({ failed: [], failedWait: 'attempts', retake: 'after_plan' });
    node.raw.exec('UPDATE assessment SET allows_retake = 0');
    expect(await result(100)).toMatchObject({ failed: [], failedWait: 'sync' });
    expect(FAILED_WAIT.sync).toMatch(/cuando se envíen/);

    await sync(snapshot(id));
    expect(await result(100)).toMatchObject({
      failedWait: null,
      failed: [
        { questionId: 102, position: 2, prompt: 'Texto del profesor', chosen: 'Opción 11-2', right: 'Opción 11-1' },
        { questionId: 103, position: 3, prompt: 'Pregunta 12', chosen: null, right: 'Opción 12-1' },
      ],
    });
  });

  it('goes away when the teacher opens another attempt, and while one is in progress here', async () => {
    const id = await present();
    const rows = snapshot(id);
    node.raw.exec("UPDATE assessment SET closes_at = '2026-12-20T15:30:00', creates_plan = 0");
    await sync(rows);
    expect((await result(3600)).failed).toHaveLength(2);
    // Reopened: the server stops sending them, and this phone does not show them even before that download.
    node.raw.exec("UPDATE assessment SET closes_at = '2026-12-25T15:00:00'");
    expect(await result(3600)).toMatchObject({ failed: [], failedWait: 'attempts', retake: 'ready' });
    await startAttempt(node.db, { studentId: 3, assessmentId: 1, now: at(3600) });
    expect(await result(3700)).toMatchObject({ failed: [], failedWait: 'attempts', retake: null });
    await sync({ ...rows, failed_question: [] });
    expect(node.all('SELECT * FROM failed_question')).toEqual([]);
  });

  it('with a server that does not send it, everything else works and nothing is promised', async () => {
    const id = await present();
    node.raw.exec('UPDATE assessment SET allows_retake = 0');
    const { failed_question: _, ...older } = snapshot(id);
    await sync(older);
    expect(await result(100)).toMatchObject({ masteryPct: 33.33, cards: { right: 1, failed: 2 }, failed: [], failedWait: null });
  });
});
