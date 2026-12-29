// Evaluación diagnóstica of a deck (CU-09, RF-10) on the phone, also offline. It is an attempt like the ones of a teacher,
// without a clock: what each answer took is measured by the caller. The server makes it (memora-api,
// src/assessments/diagnostic.ts) and, when it grades it, leaves the cards as they are left here.
import { getDailyQueue, saveKnownCard } from '../../services/review';
import { recordChange } from '../../services/sync';
import { runExclusive, type SyncDatabase } from '../../services/sync/database';
import { atomically, type AttemptView, insertAttempt, isSuspendedDeck, loadAttempt, saveAnswer } from '../assessments/attempts';

export type DiagnosticOffer = { deckId: number; deckName: string; questions: number };
export type DiagnosticView = Pick<AttemptView, 'attemptId' | 'isFinished' | 'startedHere' | 'answered' | 'total' | 'question'> & {
  deckName: string;
  /** Cards of the deck: the ones answered right and the ones still new. */
  known: number;
  toLearn: number;
};

type OfferRow = DiagnosticOffer & { assessmentId: number };

/** Decks with a diagnostic the person never presented and without any card they have studied. */
const readOfferRows = (db: SyncDatabase, studentId: number, deckId: number | null) =>
  db.getAllAsync<OfferRow>(
    `SELECT a.assessment_id AS assessmentId, d.deck_id AS deckId, d.name AS deckName, COUNT(*) AS questions
       FROM assessment a JOIN deck d ON d.deck_id = a.deck_id AND d.is_deleted = 0
       JOIN question q ON q.assessment_id = a.assessment_id JOIN card c ON c.card_id = q.card_id
      WHERE a.type = 'diagnostic' AND a.status = 'published' AND d.deck_id = COALESCE(?, d.deck_id) AND NOT ${isSuspendedDeck('a.deck_id')}
        AND (d.subject_id IS NOT NULL OR d.author_id = ?)
        AND NOT EXISTS (SELECT 1 FROM attempt t JOIN assessment o ON o.assessment_id = t.assessment_id AND o.type = 'diagnostic'
                         WHERE t.student_id = ? AND o.deck_id = d.deck_id)
        AND NOT EXISTS (SELECT 1 FROM card_state x JOIN card k ON k.card_id = x.card_id
                         WHERE x.student_id = ? AND k.deck_id = d.deck_id AND x.status <> 'new')
      GROUP BY a.assessment_id ORDER BY a.assessment_id`,
    [deckId, studentId, studentId, studentId],
  );

/** The diagnostic of one deck, while it can be presented. */
export const readDeckOffer = (db: SyncDatabase, studentId: number, deckId: number): Promise<DiagnosticOffer | null> =>
  runExclusive(db, async () => (await readOfferRows(db, studentId, deckId))[0] ?? null);

/** The ones of the decks that the review of today would start, in its order. `skipped`: decks not to offer. */
export async function readReviewOffers(db: SyncDatabase, studentId: number, skipped: number[], now: Date): Promise<DiagnosticOffer[]> {
  const offers = new Map((await runExclusive(db, () => readOfferRows(db, studentId, null))).map((offer) => [offer.deckId, offer]));
  skipped.forEach((deckId) => offers.delete(deckId));
  if (!offers.size) return [];
  const { cards } = await getDailyQueue(db, { studentId, now });
  const started = new Set(cards.filter((card) => card.memory.status === 'new').map((card) => card.deckId));
  return [...started].flatMap((deckId) => offers.get(deckId) ?? []);
}

type Person = { studentId: number; now: Date };
type Step = Person & { attemptId: string };

async function load(db: SyncDatabase, studentId: number, attemptId: string): Promise<DiagnosticView | null> {
  const attempt = await loadAttempt(db, studentId, attemptId);
  const deck = await db.getFirstAsync<Pick<DiagnosticView, 'deckName' | 'known' | 'toLearn'>>(
    `SELECT d.name AS deckName, (SELECT COUNT(*) FROM answer r WHERE r.attempt_id = t.attempt_id AND r.is_correct = 1) AS known,
            (SELECT COUNT(*) FROM card c LEFT JOIN card_state x ON x.card_id = c.card_id AND x.student_id = t.student_id
              WHERE c.deck_id = d.deck_id AND c.is_active = 1 AND COALESCE(x.status, 'new') = 'new') AS toLearn
       FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id JOIN deck d ON d.deck_id = a.deck_id
      WHERE t.attempt_id = ?`,
    [attemptId],
  );
  return attempt && deck && { ...attempt, ...deck };
}

/** The attempt of the deck, which starts now if there was none; null when its diagnostic can no longer be presented. */
export const openDiagnostic = (db: SyncDatabase, { studentId, now }: Person, deckId: number): Promise<DiagnosticView | null> =>
  atomically(db, async () => {
    const attempt = await db.getFirstAsync<{ id: string }>(
      `SELECT t.attempt_id AS id FROM attempt t JOIN assessment a ON a.assessment_id = t.assessment_id AND a.type = 'diagnostic'
        WHERE t.student_id = ? AND a.deck_id = ? ORDER BY t.started_here DESC LIMIT 1`,
      [studentId, deckId],
    );
    if (attempt) return load(db, studentId, attempt.id);
    const [offer] = await readOfferRows(db, studentId, deckId);
    return offer ? load(db, studentId, await insertAttempt(db, { studentId, assessmentId: offer.assessmentId, now }, 1)) : null;
  });

/** Ends the attempt: each right answer leaves its card in review, and every other card of the deck stays new. */
async function finish(db: SyncDatabase, { studentId, attemptId, now }: Step, startedAt: Date) {
  // With the clock of the phone set back meanwhile, the server takes the start as the end.
  const at = now < startedAt ? startedAt : now;
  await recordChange(db, 'attempt', attemptId, 'update', { attempt_id: attemptId, finished_at: at.toISOString() });
  // A question about a corrected card points to a copy of how it was: the one to review is review_card_id.
  const right = await db.getAllAsync<{ cardId: number; responseTimeMs: number | null }>(
    `SELECT c.card_id AS cardId, r.response_time_ms AS responseTimeMs
       FROM answer r JOIN question q ON q.question_id = r.question_id JOIN card c ON c.card_id = COALESCE(q.review_card_id, q.card_id)
      WHERE r.attempt_id = ? AND r.is_correct = 1 AND (q.review_card_id IS NOT NULL OR c.is_active = 1)`,
    [attemptId],
  );
  for (const answer of right) await saveKnownCard(db, { studentId, now: at, ...answer });
}

type Answer = { questionId: number; /** Null for "No lo sé todavía". */ optionId: number | null; timeMs: number };

/** Answers the question on screen, and ends after the last one. If it is no longer the current one (a double tap), nothing is saved. */
export const answerDiagnostic = (db: SyncDatabase, step: Step, { questionId, optionId, timeMs }: Answer): Promise<DiagnosticView | null> =>
  atomically(db, async () => {
    const { studentId, attemptId } = step;
    const attempt = await loadAttempt(db, studentId, attemptId);
    if (attempt?.question?.questionId === questionId) {
      await saveAnswer(db, attemptId, questionId, optionId, timeMs);
      if (!(await loadAttempt(db, studentId, attemptId))?.question) await finish(db, step, attempt.clock.startedAt);
    }
    return load(db, studentId, attemptId);
  });

/** Leaving before the end: what was answered counts, and the rest of the deck stays new. */
export const endDiagnostic = (db: SyncDatabase, step: Step): Promise<boolean> =>
  atomically(db, async () => {
    const attempt = await loadAttempt(db, step.studentId, step.attemptId);
    if (attempt?.canGoOn) await finish(db, step, attempt.clock.startedAt);
    return Boolean(attempt?.canGoOn);
  });

/** Decks whose diagnostic is on screen. */
export const onScreen = new Set<number>();

/** Ends the ones left halfway because the application was closed. Returns whether there were any. */
export async function settleDiagnostics(db: SyncDatabase, studentId: number, now: Date): Promise<boolean> {
  const open = await db.getAllAsync<{ attemptId: string; deckId: number }>(
    `SELECT t.attempt_id AS attemptId, a.deck_id AS deckId FROM attempt t
       JOIN assessment a ON a.assessment_id = t.assessment_id AND a.type = 'diagnostic'
      WHERE t.student_id = ? AND t.finished_at IS NULL AND t.started_here = 1`,
    [studentId],
  );
  let ended = false;
  for (const { attemptId, deckId } of open) {
    if (!onScreen.has(deckId)) ended = (await endDiagnostic(db, { studentId, attemptId, now })) || ended;
  }
  return ended;
}
