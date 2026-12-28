// State of Revisar preguntas (31): what is being written or moved, and each change sent to the server.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import type { Assessment } from '../../services/api/teacherAssessments';
import { onSyncFinished, requestSync } from '../../services/sync';
import { errorMessage } from '../teacher/texts';
import { type AssessmentsClient, isUncertain } from './client';

/** Not saved yet: the wording of a question, or the order while one is being moved. */
export type Pending = { kind: 'prompt'; questionId: number; text: string } | { kind: 'order'; questionId: number; order: number[] };
type Message = { tone: 'info' | 'error'; text: string };

export const moveTo = (order: number[], id: number, index: number): number[] => {
  const rest = order.filter((other) => other !== id);
  return [...rest.slice(0, index), id, ...rest.slice(index)];
};

/** Its questions change until somebody can answer them. */
export const canEditQuestions = ({ phase, hasAttempts }: Pick<Assessment, 'phase' | 'hasAttempts'>) =>
  (phase === 'draft' || phase === 'scheduled') && !hasAttempts;

const idsOf = ({ questions }: Assessment) => questions.map((q) => q.questionId);

const hasCards = (now: Assessment, cardIds: number[]) => cardIds.every((cardId) => now.questions.some((q) => q.cardId === cardId));
const addedText = ({ length }: number[]) => (length === 1 ? 'Agregaste una pregunta al final.' : `Agregaste ${length} preguntas al final.`);

type Options = {
  client: AssessmentsClient;
  assessment: Assessment;
  onChange: (assessment: Assessment) => void;
  /** Loads it again without losing what is shown. */
  onRefresh: () => void;
  notice: string | null;
};

export function useReview({ client, assessment, onChange, onRefresh, notice }: Options) {
  const id = assessment.assessmentId;
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<Message | null>(notice ? { tone: 'info', text: notice } : null);
  const [busy, setBusy] = useState(false);
  /** Changes at once, unlike `busy`: a double tap must not send it twice. */
  const working = useRef(false);

  /** Cards that may have been added: the answer was lost, and so was the one that would have told. */
  const [unseen, setUnseen] = useState<number[] | null>(null);
  useEffect(() => {
    if (unseen === null) return undefined;
    // The sync knows when the connection is back: it tries again by itself until then.
    const stop = onSyncFinished(({ offline }) => {
      if (!offline) onRefresh();
    });
    void requestSync();
    return stop;
  }, [unseen, onRefresh]);
  // What the server has now settles it.
  useEffect(() => {
    if (unseen === null) return;
    if (hasCards(assessment, unseen)) setMessage({ tone: 'info', text: addedText(unseen) });
    setUnseen(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessment]);

  const textOf = (questionId: number) => assessment.questions.find((q) => q.questionId === questionId)?.prompt;
  const dirty =
    pending !== null && (pending.kind === 'prompt' ? pending.text.trim() !== textOf(pending.questionId) : pending.order.join() !== idsOf(assessment).join());

  /**
   * Sends one change and shows how the assessment ends up. `reached` tells that it was already done: a retry after a lost
   * answer. When the server says no, what it has now replaces what was shown.
   */
  const run = async (work: () => Promise<Assessment>, done: string | null, reached: (now: Assessment) => boolean = () => false): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setMessage(null);
    const finish = (now: Assessment) => {
      onChange(now);
      setMessage(done ? { tone: 'info', text: done } : null);
      if (now.status !== 'draft') void requestSync();
      return true;
    };
    try {
      return finish(await work());
    } catch (err) {
      const refused = err instanceof ApiError && [400, 404, 409].includes(err.status);
      const now = refused ? await client.detail(id).catch(() => null) : null;
      if (now && reached(now)) return finish(now);
      if (now) {
        onChange(now);
        // The order was of other questions; a text is only lost with its question.
        setPending((p) => (p?.kind === 'prompt' && idsOf(now).includes(p.questionId) ? p : null));
      }
      const fields = err instanceof ApiError ? Object.values(err.fields) : [];
      setMessage({ tone: 'error', text: fields.length > 0 ? fields.join(' ') : errorMessage(err) });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  /** Saves what is pending, before anything else. Resolves to whether there is nothing left to save. */
  const flush = async (): Promise<boolean> => {
    if (working.current) return false;
    // It opened meanwhile: that text can no longer be saved, and it must not stop anything else.
    if (pending?.kind === 'prompt' && !canEditQuestions(assessment)) return true;
    if (pending && dirty) {
      if (pending.kind === 'prompt' && !pending.text.trim()) {
        setMessage({ tone: 'error', text: 'Escribe el enunciado.' });
        return false;
      }
      const work = () => (pending.kind === 'prompt' ? client.rewrite(id, pending.questionId, pending.text.trim()) : client.reorder(id, pending.order));
      if (!(await run(work, null))) return false;
    }
    setPending(null);
    return true;
  };
  /** After a lost answer it looks whether they were added: their cards would leave the sheet without showing up here. */
  const addCards = async (cardIds: number[]): Promise<Assessment> => {
    try {
      return await client.addQuestions(id, cardIds);
    } catch (err) {
      const now = isUncertain(err) ? await client.detail(id).catch(() => null) : null;
      if (now && hasCards(now, cardIds)) return now;
      if (!now && isUncertain(err)) setUnseen(cardIds);
      throw err;
    }
  };
  const after = async (work: () => Promise<boolean>) => (await flush()) && work();

  return {
    pending,
    dirty,
    message,
    busy,
    flush,
    clearMessage: () => setMessage(null),
    /** While something is being sent, what is written after it would be lost. */
    write: (text: string) => {
      if (!working.current && pending?.kind === 'prompt') setPending({ ...pending, text });
    },
    open: (questionId: number) => after(async () => {
      setPending({ kind: 'prompt', questionId, text: textOf(questionId) ?? '' });
      return true;
    }),
    startMoving: (questionId: number) => after(async () => {
      setPending({ kind: 'order', questionId, order: idsOf(assessment) });
      return true;
    }),
    /** Gives up what is pending. */
    discard: () => {
      if (working.current) return;
      setPending(null);
      setMessage(null);
    },
    place: (index: number) => {
      if (!working.current && pending?.kind === 'order') setPending({ ...pending, order: moveTo(pending.order, pending.questionId, index) });
    },
    removeQuestion: async (questionId: number, number: number) => {
      // What was being written in it goes with it.
      if (pending?.questionId !== questionId && !(await flush())) return false;
      const removed = await run(
        () => client.removeQuestion(id, questionId),
        `Quitaste la pregunta ${number}. Puedes volver a ponerla con «Agregar».`,
        (now) => !idsOf(now).includes(questionId),
      );
      if (removed) setPending(null);
      return removed;
    },
    loadCards: async () => {
      const cards = await client.availableCards(id);
      if (unseen !== null) onRefresh();
      return cards;
    },
    /** Leaving the sheet: what may have been added is not left untold. */
    stopAdding: () => {
      if (unseen !== null) onRefresh();
    },
    add: (cardIds: number[]) =>
      after(() =>
        run(
          () => addCards(cardIds),
          addedText(cardIds),
          (now) => hasCards(now, cardIds),
        ),
      ),
    publish: () =>
      run(() => client.publish(id), 'Publicaste la evaluación. Tus estudiantes la verán en Evaluar.', (now) => now.status === 'published'),
    close: () => run(() => client.close(id), 'Cerraste la evaluación. Nadie más puede empezarla.', (now) => now.phase === 'closed'),
    reopen: (closesAt: string) =>
      run(
        () => client.reopen(id, closesAt),
        'Reabriste la evaluación.',
        (now) => now.status === 'published' && now.closesAt !== null && Date.parse(`${now.closesAt}Z`) === Date.parse(closesAt),
      ),
  };
}
export type Review = ReturnType<typeof useReview>;
