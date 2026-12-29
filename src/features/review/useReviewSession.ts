// One review session (CU-10): goes through the daily queue, measures each answer and saves it at once.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { mistakeFeedback, successFeedback } from '../../components/feedback';
import { type CardExplanation, explainCard, getDailyQueue, previewRatings, type Rating, type RatingPreview, recordReview, type ReviewSource } from '../../services/review';
import { masteredUnitsStore } from '../../services/idListStore';
import { type MasteredUnit, readMasteredUnit } from '../../services/review/mastery';
import { onSyncFinished, ReadOnlyInstitutionError } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import { type DaySummary, isRightAnswer, loadDaySummary, loadSessionCard, type SessionCard } from './sessionData';
import { afterAnswer, EMPTY_QUEUE, nextCard, totalCards, withoutCard } from './sessionQueue';
import { useActiveTimer } from './useActiveTimer';

const leftForLater = (source?: ReviewSource) =>
  `Dejaste una tarjeta para después porque falta su imagen. Volverá la próxima vez que ${source === 'practice' ? 'practiques' : 'repases'}.`;

export type ShownCard = { card: SessionCard; position: number; total: number };
export type AnsweredCard = {
  /** The review is saved with this moment, so the interval of each button is the one that gets scheduled. */
  at: Date;
  responseTimeMs: number;
  /** Text of the chosen option, the written answer or the ordered steps; null when the card was turned without answering. */
  answer: string | null;
  previews: RatingPreview[];
};
export type ReviewState =
  | { phase: 'loading' | 'error' }
  | { phase: 'question'; shown: ShownCard }
  | { phase: 'answer'; shown: ShownCard; answered: AnsweredCard; saving: boolean; saveFailed: boolean }
  /** Unidad dominada (16), between two cards. The review that achieved it is already saved. */
  | { phase: 'mastered'; unit: MasteredUnit }
  /** done: there were cards in this session; empty: there was nothing to review. */
  | { phase: 'done' | 'empty'; summary: DaySummary; /** Cards left for later because their image was missing. */ withoutImage: number };

/**
 * The rating buttons appear where "Ver respuesta" was, and the other way round: the second tap of a double tap would
 * rate a card the student has not read. Taps this soon after a face appears are ignored.
 */
const IGNORE_TAPS_MS = 500;

/** Cards to review instead of the queue of the day. Keep the same object between renders. */
export type OtherCards = {
  source: ReviewSource;
  /** Asked again when they run out. `done`: cards already finished; 0 when the session starts, or starts over. */
  load: (now: Date, done: number) => Promise<number[]>;
  /** After saving each answer. */
  onSaved?: (rating: Rating) => void;
};

/**
 * The unit that this card has just finished mastering, only the first time. It is written down before showing it, so
 * closing the application on that screen does not bring it back. Whatever fails here never stops the session.
 */
async function newMasteredUnit(db: SyncDatabase, studentId: number, cardId: number): Promise<MasteredUnit | null> {
  const unit = await readMasteredUnit(db, studentId, cardId).catch(() => null);
  return unit && (await masteredUnitsStore.add(studentId, unit.unitId).catch(() => true)) ? unit : null;
}

export function useReviewSession(db: SyncDatabase, studentId: number, other?: OtherCards) {
  const [state, setState] = useState<ReviewState>({ phase: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(state);
  const queue = useRef(EMPTY_QUEUE);
  /** Cards that cannot be reviewed now (a sync removed them or suspended their institution). */
  const skipped = useRef(new Set<number>());
  /** The ones of `skipped` whose image was missing. */
  const leftWithoutImage = useRef(new Set<number>());
  const busy = useRef(false);
  const faceShownAt = useRef(0);
  const { restart, read } = useActiveTimer();

  const show = useCallback((next: ReviewState) => {
    if (next.phase !== latest.current.phase) faceShownAt.current = Date.now();
    latest.current = next;
    setState(next);
  }, []);

  /** Call it when something that covered the card goes away: its last tap may be a double one too. */
  const ignoreNextTap = useCallback(() => {
    faceShownAt.current = Date.now();
  }, []);

  const tappedTooSoon = useCallback(() => {
    const elapsed = Date.now() - faceShownAt.current;
    return elapsed >= 0 && elapsed < IGNORE_TAPS_MS;
  }, []);

  /** One action at a time: a second tap while the first one is being saved does nothing. */
  const run = useCallback(
    async (work: () => Promise<void>) => {
      if (busy.current) return;
      busy.current = true;
      try {
        await work();
      } catch {
        show({ phase: 'error' });
      } finally {
        busy.current = false;
      }
    },
    [show],
  );

  /** Shows the next card. When the session runs out, asks for the queue again: a unit may have been unlocked. */
  const advance = useCallback(async () => {
    for (;;) {
      const now = new Date();
      const cardId = nextCard(queue.current, now);
      if (cardId === null) {
        const ids = other ? await other.load(now, queue.current.done) : (await getDailyQueue(db, { studentId, now })).cards.map((c) => c.cardId);
        const pending = ids.filter((id) => !skipped.current.has(id));
        if (pending.length) {
          queue.current = { ...queue.current, pending };
          continue;
        }
        show({ phase: queue.current.done ? 'done' : 'empty', summary: await loadDaySummary(db, studentId, now), withoutImage: leftWithoutImage.current.size });
        return;
      }
      const card = await loadSessionCard(db, studentId, cardId);
      if (card) {
        show({ phase: 'question', shown: { card, position: queue.current.done + 1, total: totalCards(queue.current) } });
        restart();
        return;
      }
      skipped.current.add(cardId);
      queue.current = withoutCard(queue.current, cardId);
    }
  }, [db, studentId, other, show, restart]);

  /** True when the card can no longer be reviewed, so the session has to go on without it. */
  const skipIfGone = useCallback(
    async (cardId: number, err: unknown) => {
      const readOnly = err instanceof ReadOnlyInstitutionError;
      if (!readOnly && (await loadSessionCard(db, studentId, cardId))) return false;
      if (readOnly) setNotice(err.message);
      skipped.current.add(cardId);
      queue.current = withoutCard(queue.current, cardId);
      return true;
    },
    [db, studentId],
  );

  /** Goes on without a card whose image is missing: rating it without seeing it would spoil its schedule. */
  const skip = useCallback(async () => {
    if (tappedTooSoon()) return;
    return run(async () => {
      const current = latest.current;
      if (current.phase !== 'question') return;
      const { cardId } = current.shown.card;
      skipped.current.add(cardId);
      queue.current = withoutCard(queue.current, cardId);
      leftWithoutImage.current.add(cardId);
      setNotice(leftForLater(other?.source));
      ignoreNextTap(); // The next card may have the same button in the same place.
      await advance();
    });
  }, [run, advance, other, ignoreNextTap, tappedTooSoon]);

  /** The time counts from when the image is seen: its download is not part of the answer. */
  const imageReady = useCallback(() => {
    if (latest.current.phase === 'question') restart();
  }, [restart]);

  const flip = useCallback(
    async (answer: string | null) => {
      if (tappedTooSoon()) return;
      const responseTimeMs = read();
      const at = new Date();
      return run(async () => {
        const current = latest.current;
        if (current.phase !== 'question') return;
        setNotice(null);
        const { card } = current.shown;
        const { cardId } = card;
        try {
          const previews = await previewRatings(db, { studentId, cardId, now: at, responseTimeMs });
          show({ ...current, phase: 'answer', answered: { at, responseTimeMs, answer, previews }, saving: false, saveFailed: false });
          if (answer === null) return;
          if (isRightAnswer(card, answer)) successFeedback();
          else if (card.mode !== 'typing') mistakeFeedback(); // A written one may be right in other words.
        } catch (err) {
          if (!(await skipIfGone(cardId, err))) throw err;
          await advance();
        }
      });
    },
    [db, studentId, run, read, show, advance, skipIfGone, tappedTooSoon],
  );

  const rate = useCallback(
    async (rating: Rating) => {
      if (tappedTooSoon()) return;
      return run(async () => {
        const current = latest.current;
        if (current.phase !== 'answer') return;
        const { cardId } = current.shown.card;
        const { at, responseTimeMs } = current.answered;
        show({ ...current, saving: true, saveFailed: false });
        let justMastered = false;
        try {
          const saved = await recordReview(db, { studentId, cardId, now: at, rating, responseTimeMs, source: other?.source });
          queue.current = afterAnswer(queue.current, cardId, saved.intervalDays === 0 ? saved.memory.dueAt : null);
          justMastered = saved.justMastered;
          other?.onSaved?.(rating);
        } catch (err) {
          if (!(await skipIfGone(cardId, err))) return show({ ...current, saveFailed: true });
          return advance();
        }
        const unit = justMastered ? await newMasteredUnit(db, studentId, cardId) : null;
        if (unit) {
          show({ phase: 'mastered', unit });
          return successFeedback();
        }
        await advance();
        if (latest.current.phase === 'done' || rating >= 3) successFeedback();
        else if (rating === 1) mistakeFeedback();
      });
    },
    [db, studentId, other, run, show, advance, skipIfGone, tappedTooSoon],
  );

  /** Data of "¿Por qué veo esta tarjeta?" as of the moment the card was answered. */
  const explain = useCallback(async (): Promise<CardExplanation> => {
    const current = latest.current;
    if (current.phase !== 'answer') throw new Error('There is no answered card on screen');
    const why = await explainCard(db, { studentId, cardId: current.shown.card.cardId, now: current.answered.at });
    return other?.source === 'reinforcement' ? { ...why, reason: 'plan' } : why;
  }, [db, studentId, other]);

  const retry = useCallback(() => run(advance), [run, advance]);
  /** Leaves Unidad dominada for the next card. */
  const goOn = useCallback(async () => {
    if (latest.current.phase === 'mastered' && !tappedTooSoon()) await run(advance);
  }, [run, advance, tappedTooSoon]);

  /** From the end, the same cards again, counted from the first one. Their images may have arrived. */
  const startOver = useCallback(async () => {
    if (tappedTooSoon()) return;
    await run(async () => {
      queue.current = EMPTY_QUEUE;
      leftWithoutImage.current.forEach((cardId) => skipped.current.delete(cardId));
      leftWithoutImage.current.clear();
      setNotice(null);
      await advance();
    });
  }, [run, advance, tappedTooSoon]);

  useEffect(() => {
    retry();
    // Back from the background or after a sync, the card may have other data and "now" may be another day.
    const refresh = async () => {
      const current = latest.current;
      if (current.phase === 'empty') return retry();
      if (current.phase !== 'answer' || current.saving) return;
      const { cardId } = current.shown.card;
      const at = new Date();
      const previews = await previewRatings(db, { studentId, cardId, now: at, responseTimeMs: current.answered.responseTimeMs }).catch(() => null);
      if (previews && latest.current === current) show({ ...current, answered: { ...current.answered, at, previews } });
    };
    const stopSync = onSyncFinished(() => void refresh());
    const subscription = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => {
      stopSync();
      subscription.remove();
    };
  }, [db, studentId, retry, show]);

  return { state, notice, flip, rate, skip, imageReady, explain, ignoreNextTap, retry, goOn, startOver };
}

export type ReviewSession = ReturnType<typeof useReviewSession>;
