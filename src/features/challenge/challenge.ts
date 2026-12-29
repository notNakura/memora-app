// A Reto de dominio on the phone (CU-11), also offline. Each answer is saved and queued at once, in the order the server
// expects: the challenge, its cards and, last, its end (memora-api, src/sync/push.ts).
// The caller measures the time of each question; here it is only compared with its limit.
import { type ChallengeRun, challengeStore } from '../../services/challengeStore';
import { parseUtc } from '../../services/review/dates';
import { saveReview } from '../../services/review/reviews';
import { newRecordId, recordChange } from '../../services/sync';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { orderKey } from '../assessments/attempts';
import { type ChallengeCard, propose, readStableCards, SECONDS_PER_QUESTION } from './challengeCards';

/** What the person sees: it does not say which option is right. */
export type ChallengeQuestion = {
  cardId: number;
  prompt: string;
  options: { id: number; text: string }[];
  limitMs: number;
  /** Already used before a pause. */
  usedMs: number;
};
export type ChallengeView = {
  challengeId: string;
  /** Answered, whether on time or not. */
  answered: number;
  confirmed: number;
  /** Changes when a card can no longer be asked: its deck was removed or its institution, suspended. */
  total: number;
  /** One extra-time request adds this much. */
  secondsPerQuestion: number;
  /** Null when it is over. */
  question: ChallengeQuestion | null;
};
export type ChallengeOffer =
  | { kind: 'new'; cards: number; minutes: number; secondsPerQuestion: number; beforeExam: boolean }
  /** One left halfway, which can go on for a day. */
  | { kind: 'paused'; left: number };

/** `timeScale`: more time for whoever listens to the questions with a screen reader. */
type Input = { studentId: number; now: Date; timeScale?: number };
type Step = { studentId: number; challengeId: string; now: Date };

/** One left halfway can go on for this long. */
const RESUME_MS = 86_400_000;

/** One change at a time, all of it or nothing, never in the middle of a pull. */
function atomically<T>(db: SyncDatabase, work: () => Promise<T>): Promise<T> {
  return runExclusive(db, async () => {
    await db.execAsync('SAVEPOINT challenge_step;');
    try {
      const result = await work();
      await db.execAsync('RELEASE challenge_step;');
      return result;
    } catch (err) {
      await db.execAsync('ROLLBACK TO challenge_step; RELEASE challenge_step;');
      throw err;
    }
  });
}

type ChallengeRow = { started_at: string; finished_at: string | null; time_per_question_sec: number; extra_time_sec: number; pauses: number };
type Current = { run: ChallengeRun; row: ChallengeRow; left: ChallengeCard[]; view: ChallengeView };

/** The challenge this phone has halfway; null when there is none. */
async function load(db: SyncDatabase, studentId: number, now: Date): Promise<Current | null> {
  const { run } = await challengeStore.get(studentId);
  if (!run) return null;
  const row = await db.getFirstAsync<ChallengeRow>(
    'SELECT * FROM challenge WHERE challenge_id = ? AND student_id = ? AND finished_at IS NULL',
    [run.id, studentId],
  );
  if (!row) return null;
  const answers = await db.getAllAsync<{ card_id: number; confirmed: number }>('SELECT card_id, confirmed FROM challenge_card WHERE challenge_id = ?', [run.id]);
  const done = new Set(answers.map((a) => a.card_id));
  const askable = new Map((await readStableCards(db, studentId, now, parseUtc(row.started_at))).map((card) => [card.cardId, card]));
  const left = run.cards.flatMap((id) => (!done.has(id) && askable.get(id)) || []);
  const next = left[0];
  const paused = next && run.paused?.cardId === next.cardId ? run.paused : null;
  const view: ChallengeView = {
    challengeId: run.id,
    answered: answers.length,
    confirmed: answers.filter((a) => a.confirmed === 1).length,
    total: answers.length + left.length,
    secondsPerQuestion: row.time_per_question_sec,
    question: next
      ? {
          cardId: next.cardId,
          prompt: next.front,
          options: next.options.map(({ id, text }) => ({ id, text })).sort((a, b) => orderKey(run.id, a.id) - orderKey(run.id, b.id)),
          limitMs: (row.time_per_question_sec + (paused?.extraSec ?? 0)) * 1000,
          usedMs: paused?.usedMs ?? 0,
        }
      : null,
  };
  return { run, row, left, view };
}

const canResume = ({ row, view }: Current, now: Date) =>
  view.question !== null && Math.abs(now.getTime() - parseUtc(row.started_at).getTime()) < RESUME_MS;

async function secondsFor(db: SyncDatabase, { studentId, timeScale = 1 }: Input) {
  const user = await db.getFirstAsync<{ time_factor: number }>('SELECT time_factor FROM app_user WHERE user_id = ?', [studentId]);
  return Math.round(SECONDS_PER_QUESTION * (user?.time_factor ?? 1) * timeScale);
}

/** What Hoy shows: the challenge left halfway, a new one, or nothing. */
export const readOffer = (db: SyncDatabase, input: Input): Promise<ChallengeOffer | null> =>
  runExclusive(db, async () => {
    const { studentId, now } = input;
    const current = await load(db, studentId, now);
    if (current && canResume(current, now)) return { kind: 'paused', left: current.left.length };
    const proposal = await propose(db, studentId, (await challengeStore.get(studentId)).postponedAt, now);
    if (!proposal) return null;
    const cards = proposal.cards.length;
    const secondsPerQuestion = await secondsFor(db, input);
    return { kind: 'new', cards, minutes: Math.max(1, Math.round((cards * secondsPerQuestion) / 60)), secondsPerQuestion, beforeExam: proposal.beforeExam };
  });

/** "Ahora no". One left halfway stays without an end: its answers count, and what was not asked does not. */
export const postpone = (db: SyncDatabase, { studentId, now }: Input): Promise<void> =>
  runExclusive(db, () => challengeStore.set(studentId, { postponedAt: now.toISOString() }));

/** Goes on with the one left halfway or starts the one proposed; null when there is neither. */
export const openChallenge = (db: SyncDatabase, input: Input): Promise<ChallengeView | null> =>
  atomically(db, async () => {
    const { studentId, now } = input;
    const current = await load(db, studentId, now);
    if (current && canResume(current, now)) return current.view;
    const proposal = await propose(db, studentId, (await challengeStore.get(studentId)).postponedAt, now);
    if (!proposal) return null;
    const id = newRecordId();
    const seconds = await secondsFor(db, input);
    const cards = proposal.cards.map((card) => card.cardId).sort((a, b) => orderKey(id, a) - orderKey(id, b));
    await recordChange(db, 'challenge', id, 'insert', {
      ...{ challenge_id: id, student_id: studentId, started_at: now.toISOString() },
      ...{ total_time_sec: seconds * cards.length, time_per_question_sec: seconds, extra_time_sec: 0, pauses: 0 },
    });
    await challengeStore.set(studentId, { run: { id, cards } });
    return (await load(db, studentId, now))!.view;
  });

/** The current challenge if it is still the one on screen. */
async function currentOf(db: SyncDatabase, { studentId, challengeId, now }: Step) {
  const current = await load(db, studentId, now);
  return current?.run.id === challengeId ? current : null;
}

/** The answer, its review and, after the last card, the end. An option after the limit counts as time out. */
async function saveAnswer(db: SyncDatabase, { studentId, challengeId, now }: Step, current: Current, optionId: number | null, usedMs: number) {
  const card = current.left[0];
  const { limitMs } = current.view.question!;
  const option = usedMs < limitMs ? card.options.find((o) => o.id === optionId) : undefined;
  const confirmed = option?.isCorrect === true;
  const responseTimeMs = Math.round(Math.min(Math.max(0, usedMs), limitMs));
  await saveReview(db, { studentId, cardId: card.cardId, now, rating: confirmed ? 3 : 1, responseTimeMs, source: 'challenge', challengeId });
  await recordChange(db, 'challenge_card', `${challengeId}:${card.cardId}`, 'insert', {
    ...{ challenge_id: challengeId, card_id: card.cardId, selected_option_id: option?.id ?? null },
    ...{ response_time_ms: responseTimeMs, confirmed },
  });
}

/** The challenge as it is after a change. Without more cards to ask, it ends. */
async function settled(db: SyncDatabase, step: Step): Promise<ChallengeView | null> {
  const current = await currentOf(db, step);
  if (current && !current.view.question && current.view.answered > 0) {
    await recordChange(db, 'challenge', step.challengeId, 'update', { challenge_id: step.challengeId, finished_at: step.now.toISOString() });
  }
  return current?.view ?? null;
}

type Answer = { cardId: number; optionId: number | null; usedMs: number };

/** Answers the question on screen; a null option means time out. If it is no longer the current one (a double tap), nothing is saved. */
export const answerChallenge = (db: SyncDatabase, step: Step, { cardId, optionId, usedMs }: Answer): Promise<ChallengeView | null> =>
  atomically(db, async () => {
    const current = await currentOf(db, step);
    if (current?.view.question?.cardId === cardId) await saveAnswer(db, step, current, optionId, usedMs);
    return settled(db, step);
  });

/** Stops the clock where it was. If the time was already over, the question counts and the pause is before the next one. */
export const pauseChallenge = (db: SyncDatabase, step: Step, { cardId, usedMs }: Omit<Answer, 'optionId'>): Promise<ChallengeView | null> =>
  atomically(db, async () => {
    const current = await currentOf(db, step);
    if (current?.view.question?.cardId !== cardId) return settled(db, step);
    await recordChange(db, 'challenge', step.challengeId, 'update', { challenge_id: step.challengeId, pauses: current.row.pauses + 1 });
    if (usedMs >= current.view.question.limitMs) {
      await saveAnswer(db, step, current, null, usedMs);
      return settled(db, step);
    }
    const extraSec = current.view.question.limitMs / 1000 - current.row.time_per_question_sec;
    await challengeStore.set(step.studentId, { run: { ...current.run, paused: { cardId, usedMs: Math.max(0, Math.round(usedMs)), extraSec } } });
    return settled(db, step);
  });

/** Adds the time of one more question to the one that is paused. */
export const addTime = (db: SyncDatabase, step: Step): Promise<ChallengeView | null> =>
  atomically(db, async () => {
    const current = await currentOf(db, step);
    if (!current?.view.question) return settled(db, step);
    const { run, row, view } = current;
    const { cardId, usedMs, limitMs } = current.view.question;
    const extra = row.time_per_question_sec;
    await recordChange(db, 'challenge', step.challengeId, 'update', { challenge_id: step.challengeId, extra_time_sec: row.extra_time_sec + extra });
    await challengeStore.set(step.studentId, { run: { ...run, paused: { cardId, usedMs, extraSec: limitMs / 1000 - row.time_per_question_sec + extra } } });
    return { ...view, question: { ...view.question!, limitMs: limitMs + extra * 1000 } };
  });
