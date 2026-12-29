// Local reads of the review session: the card on screen and the summary of the day.
import { getDailyQueue } from '../../services/review';
import { startOfLocalDay } from '../../services/review/dates';
import type { SyncDatabase } from '../../services/sync/database';
import { type CardPicture, localPicture } from '../cardImages/zones';
import { type CardType, sameAnswer, sameOrder, shuffled, shuffledSteps } from './cardContent';

export type CardOption = { id: number; text: string; isCorrect: boolean };
export type SessionCard = {
  cardId: number;
  type: CardType;
  front: string;
  back: string;
  /** Image with covered zones, or null. */
  picture: CardPicture | null;
  /** "SI3 · Unidad 2", or the name of a personal deck. */
  topic: string;
  /** Of a personal deck: only its author has it, so there is nobody to report an error to. */
  isPersonal: boolean;
  averageMs: number | null;
  /** How to try the answer before turning the card: pick an option, write it, order the steps, or just think it. */
  mode: 'choice' | 'typing' | 'order' | 'recall';
  /** The right option and up to three wrong ones, shuffled; empty unless mode is choice. */
  options: CardOption[];
  /** Shuffled steps; empty unless mode is order. */
  steps: string[];
};

/** Whether the chosen or written answer is the right one; a written one may be right and worded differently. */
export function isRightAnswer(card: SessionCard, answer: string): boolean {
  if (card.mode === 'choice') return card.options.some((o) => o.isCorrect && o.text === answer);
  return card.mode === 'order' ? sameOrder(answer, card.back) : sameAnswer(answer, card.back);
}

type CardRow = {
  type: CardType;
  front: string;
  back: string;
  image_id: string | null;
  image_zones: string | null;
  code: string | null;
  deck_name: string;
  unit_number: number | null;
  format: 'choice' | 'typing' | null;
  avg_response_ms: number | null;
};

/** The card as it is now on the phone; null when a sync took it away. */
export async function loadSessionCard(db: SyncDatabase, studentId: number, cardId: number): Promise<SessionCard | null> {
  const row = await db.getFirstAsync<CardRow>(
    `SELECT c.type, c.front, c.back, c.image_id, c.image_zones, s.code, d.name AS deck_name, u.number AS unit_number, cs.format, cs.avg_response_ms
       FROM card c
       JOIN deck d ON d.deck_id = c.deck_id
       LEFT JOIN subject s ON s.subject_id = d.subject_id
       LEFT JOIN unit u ON u.unit_id = c.unit_id
       LEFT JOIN card_state cs ON cs.card_id = c.card_id AND cs.student_id = ?
      WHERE c.card_id = ? AND c.is_active = 1 AND d.is_deleted = 0 AND (d.subject_id IS NOT NULL OR d.author_id = ?)`,
    [studentId, cardId, studentId],
  );
  if (!row) return null;
  const picture = localPicture(row.image_id, row.image_zones);
  // The zones are recalled all together: there is nothing to choose or to write.
  // The steps are always ordered by tapping them, never written, whatever the format of the card.
  const ordering = row.type === 'ordering';
  const typing = row.format === 'typing' && !picture && !ordering;
  const subject = row.code ?? row.deck_name;
  const options = typing || ordering ? [] : await loadOptions(db, cardId);
  return {
    cardId,
    type: row.type,
    front: row.front,
    back: row.back,
    picture,
    topic: row.unit_number === null ? subject : `${subject} · Unidad ${row.unit_number}`,
    isPersonal: row.code === null,
    averageMs: row.avg_response_ms,
    mode: ordering ? 'order' : typing ? 'typing' : options.length ? 'choice' : 'recall',
    options,
    steps: ordering ? shuffledSteps(row.back) : [],
  };
}

async function loadOptions(db: SyncDatabase, cardId: number): Promise<CardOption[]> {
  const rows = await db.getAllAsync<{ option_id: number; text: string; is_correct: number }>(
    'SELECT option_id, text, is_correct FROM card_option WHERE card_id = ?',
    [cardId],
  );
  const options = shuffled(rows.map((r) => ({ id: r.option_id, text: r.text, isCorrect: r.is_correct === 1 })));
  const right = options.find((o) => o.isCorrect);
  const wrong = options.filter((o) => !o.isCorrect).slice(0, 3);
  return right && wrong.length ? shuffled([right, ...wrong]) : [];
}

export type DaySummary = {
  /** Different cards reviewed today on this phone, in every session. */
  reviewed: number;
  /** Of them, the ones seen for the first time. */
  fresh: number;
  /** Of them, the ones answered Otra vez at least once. */
  failed: number;
  /** Cards that will be in tomorrow's queue if nothing else changes. */
  tomorrow: number;
};

export async function loadDaySummary(db: SyncDatabase, studentId: number, now: Date): Promise<DaySummary> {
  const row = await db.getFirstAsync<Omit<DaySummary, 'tomorrow'>>(
    `SELECT COUNT(DISTINCT card_id) AS reviewed,
            COUNT(DISTINCT CASE WHEN retrievability IS NULL THEN card_id END) AS fresh,
            COUNT(DISTINCT CASE WHEN rating = 1 THEN card_id END) AS failed
       FROM review_log WHERE student_id = ? AND source <> 'practice' AND datetime(occurred_at) >= datetime(?)`,
    [studentId, startOfLocalDay(now).toISOString()],
  );
  const endOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 0, 0, 0, -1);
  const { cards } = await getDailyQueue(db, { studentId, now: endOfTomorrow });
  return { reviewed: row?.reviewed ?? 0, fresh: row?.fresh ?? 0, failed: row?.failed ?? 0, tomorrow: cards.length };
}
