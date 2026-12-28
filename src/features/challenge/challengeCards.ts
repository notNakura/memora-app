// Which cards a Reto de dominio asks and when it is proposed (docs/05_logica_fsrs.md, "Reto de dominio").
import { loadExamDates, toMemory, type CardStateRow } from '../../services/review/cardMemory';
import { STUDY_CARDS_FROM } from '../../services/review/dailyQueue';
import { dayNumber, localDay, parseUtc, startOfLocalDay } from '../../services/review/dates';
import { MASTERED_STABILITY_DAYS, retrievabilityAt } from '../../services/review/fsrs';
import type { SyncDatabase } from '../../services/sync/database';
import { closingDate } from '../assessments/assessmentList';

export const MAX_CARDS = 15;
export const MIN_CARDS = 8;
export const SECONDS_PER_QUESTION = 8;
const DAYS_BETWEEN = 7;
/** Before an exam or an assessment: how soon it has to be, and how long ago the last challenge. */
const EXAM_DAYS = 3;
const POSTPONED_DAYS = 3;
const DAY_MS = 86_400_000;

export type ChallengeOption = { id: number; text: string; isCorrect: boolean };
export type ChallengeCard = { cardId: number; deckId: number; front: string; back: string; options: ChallengeOption[]; retrievability: number };

/** Same rule as the server (memora-api, src/decks/options.ts): letter case and spaces do not make another answer. */
const optionKey = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, '');

/** Four different options with a single right one, as the questions of an assessment, and none of the wrong ones is the answer of the card. */
export function isAskable(back: string, options: ChallengeOption[]): boolean {
  const wrong = options.filter((o) => !o.isCorrect).map((o) => optionKey(o.text));
  return options.length === 4 && wrong.length === 3 && new Set(options.map((o) => optionKey(o.text))).size === 4 && !wrong.includes(optionKey(back));
}

type Row = CardStateRow & { card_id: number; deck_id: number; front: string; back: string; options: string };

/**
 * Cards of the daily queue's decks that FSRS takes for known (mastered, or as stable without being it) and that can be
 * asked, the most doubtful first. Not the ones reviewed since `day` began: they were just recalled.
 */
export async function readStableCards(db: SyncDatabase, studentId: number, now: Date, day = now): Promise<ChallengeCard[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT c.card_id, c.deck_id, c.front, c.back, cs.*,
            (SELECT json_group_array(json_object('id', o.option_id, 'text', o.text, 'isCorrect', o.is_correct))
               FROM card_option o WHERE o.card_id = c.card_id) AS options
     ${STUDY_CARDS_FROM}
       AND c.type IN ('basic', 'cloze') AND datetime(cs.last_review_at) < datetime(?)
       AND (cs.status = 'mastered' OR (cs.status = 'review' AND cs.stability > ${MASTERED_STABILITY_DAYS}))`,
    [studentId, studentId, studentId, studentId, startOfLocalDay(day).toISOString()],
  );
  return rows
    .map((row) => ({
      ...{ cardId: row.card_id, deckId: row.deck_id, front: row.front, back: row.back },
      options: (JSON.parse(row.options) as { id: number; text: string; isCorrect: number }[]).map((o) => ({ ...o, isCorrect: o.isCorrect === 1 })),
      retrievability: retrievabilityAt(toMemory(row), now) ?? 0,
    }))
    .filter((card) => isAskable(card.back, card.options))
    .sort((a, b) => a.retrievability - b.retrievability || a.cardId - b.cardId);
}

/** Decks with an exam, or an assessment the person has not started, in the next EXAM_DAYS. */
async function decksBeforeExam(db: SyncDatabase, studentId: number, now: Date): Promise<Set<number>> {
  const lastDay = dayNumber(localDay(now)) + EXAM_DAYS;
  const exams = [...(await loadExamDates(db, studentId, now))].filter(([, day]) => dayNumber(day) <= lastDay).map(([deckId]) => deckId);
  const assessments = await db.getAllAsync<{ deck_id: number; opens_at: string | null; closes_at: string | null; new_closes_at: string | null }>(
    `SELECT a.deck_id, a.opens_at, a.closes_at, x.new_closes_at FROM assessment a
       JOIN enrollment e ON e.section_id = a.section_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN assessment_exception x ON x.assessment_id = a.assessment_id AND x.student_id = e.student_id
      WHERE a.type = 'teacher' AND a.status = 'published'
        AND NOT EXISTS (SELECT 1 FROM attempt t WHERE t.assessment_id = a.assessment_id AND t.student_id = e.student_id)`,
    [studentId],
  );
  const near = assessments.filter((a) => {
    const [opensAt, closesAt] = [parseUtc(a.opens_at), closingDate(a)];
    return (!opensAt || dayNumber(localDay(opensAt)) <= lastDay) && (!closesAt || closesAt > now);
  });
  return new Set([...exams, ...near.map((a) => a.deck_id)]);
}

export type Proposal = { cards: ChallengeCard[]; beforeExam: boolean };

/** Whether less than `days` went by. A date in the future comes from a wrong clock and does not count. */
const isRecent = (date: Date | null, days: number, now: Date) =>
  date !== null && date <= now && now.getTime() - date.getTime() < days * DAY_MS;

/** The challenge to propose now, or null. Not after leaving it for later, nor soon after another one. */
export async function propose(db: SyncDatabase, studentId: number, postponedAt: string | undefined, now: Date): Promise<Proposal | null> {
  if (isRecent(postponedAt ? new Date(postponedAt) : null, POSTPONED_DAYS, now)) return null;
  const last = await db.getFirstAsync<{ at: string | null }>(
    'SELECT MAX(started_at) AS at FROM challenge WHERE student_id = ? AND datetime(started_at) <= datetime(?)',
    [studentId, now.toISOString()],
  );
  const lastAt = parseUtc(last?.at ?? null);
  if (isRecent(lastAt, EXAM_DAYS, now)) return null;
  const stable = await readStableCards(db, studentId, now);
  if (stable.length < MIN_CARDS) return null;
  const decks = await decksBeforeExam(db, studentId, now);
  const forExam = stable.filter((card) => decks.has(card.deckId));
  if (forExam.length >= MIN_CARDS) return { cards: forExam.slice(0, MAX_CARDS), beforeExam: true };
  return isRecent(lastAt, DAYS_BETWEEN, now) ? null : { cards: stable.slice(0, MAX_CARDS), beforeExam: false };
}
