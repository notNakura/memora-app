// Assign a deck to sections, change its exam date and unassign it (RF-09, CU-08). The server decides, so it needs a
// connection; what it confirms is written to the phone at once.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import { onSyncFinished, requestSync } from '../../services/sync';
import type { SyncDatabase } from '../../services/sync/database';
import type { TeacherClient } from '../teacher/teacherClient';
import { errorReason } from '../teacher/texts';
import { dropAssignment, readSectionsOfDeck, saveAssignment, type SectionOfDeck } from './assignments';
import type { DeckScope } from './deckDetail';

export const ASSIGN_TEXTS = {
  /** Nobody can tell a lost answer from a request that never left. */
  offline:
    'No recibimos respuesta: necesitas conexión a internet para asignar un mazo, cambiar su fecha o quitarlo. Quizá el cambio sí llegó; si es así, lo verás aquí cuando vuelva la conexión.',
  left: 'Sobre tu último cambio en este mazo:',
  nowVisible: 'Ahora lo ven las personas de tus secciones de esta materia.',
};

const hasCode = (err: unknown, ...codes: string[]) => err instanceof ApiError && codes.includes(err.code);
const reasonOf = (err: unknown) => (hasCode(err, 'NETWORK') ? ASSIGN_TEXTS.offline : errorReason(err));

type Result = { done: string | null; problem: string | null };
/** How the last change of a deck went wrong, when its detail was closed before knowing it. Told when it is opened again. */
const untold = new Map<string, Result>();
const openDetails = new Set<() => void>();

export type AssignmentsClient = Pick<TeacherClient, 'assignDeck' | 'unassignDeck'>;
type Options = {
  db: SyncDatabase;
  scope: DeckScope;
  subjectId: number;
  client: AssignmentsClient;
  /** The deck is seen by more people now, or it can no longer be assigned: what is shown of it is old. */
  onDeckChanged: () => void;
};

export function useAssignments({ db, scope: { userId, institutionId, deckId }, subjectId, client, onDeckChanged }: Options) {
  const [sections, setSections] = useState<SectionOfDeck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** `busy` only disables the buttons on the next render: a double tap comes before. */
  const working = useRef(false);

  const refresh = useCallback(
    async () => setSections(await readSectionsOfDeck(db, { userId, subjectId, deckId })),
    [db, userId, subjectId, deckId],
  );
  useEffect(() => {
    void refresh().catch(() => setSections([]));
    return onSyncFinished(() => void refresh().catch(() => undefined));
  }, [refresh]);

  const key = `${userId}:${institutionId}:${deckId}`;
  const isOpen = useRef(false);
  useEffect(() => {
    const tell = () => {
      const result = untold.get(key);
      if (!result) return;
      untold.delete(key);
      setDone(result.done);
      setProblem(result.problem);
    };
    isOpen.current = true;
    tell();
    openDetails.add(tell);
    return () => {
      isOpen.current = false;
      openDetails.delete(tell);
    };
  }, [key]);
  const finish = (result: Result) => {
    if (isOpen.current) {
      setDone(result.done);
      setProblem(result.problem);
    } else if (result.problem) {
      untold.set(key, { ...result, problem: `${ASSIGN_TEXTS.left} ${result.problem}` });
      // The detail may already be open again.
      for (const tell of [...openDetails]) tell();
    }
  };

  /** `work` returns what was done and why the rest was not. Resolves to whether everything was done. */
  const run = async (work: () => Promise<Result>): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      const result = await work();
      await refresh();
      finish(result);
      return result.problem === null;
    } catch (err) {
      finish({ done: null, problem: reasonOf(err) });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
      void requestSync();
    }
  };

  /** One by one: the sections that fail stay out, with the reason, and the others are assigned. */
  const assign = (chosen: SectionOfDeck[], examDate: string | null) =>
    run(async () => {
      const assigned: string[] = [];
      let problemText: string | null = null;
      let nowVisible = false;
      let deckGone = false;
      for (const { sectionId, name } of chosen) {
        try {
          const result = await client.assignDeck(sectionId, deckId, examDate ?? undefined);
          await saveAssignment(db, result.assignment);
          assigned.push(name);
          nowVisible ||= result.visibilityChanged;
        } catch (err) {
          // Without connection it is not about this section.
          const reason = hasCode(err, 'NETWORK') ? ASSIGN_TEXTS.offline : `${name}: ${reasonOf(err)}`;
          problemText = problemText ? `${problemText}\n${reason}` : reason;
          deckGone = hasCode(err, 'DECK_NOT_FOUND', 'DECK_HIDDEN');
          // The other sections would fail for the same reason.
          if (deckGone || hasCode(err, 'NETWORK')) break;
        }
      }
      if (nowVisible || deckGone) onDeckChanged();
      const doneText = assigned.length > 0 ? `Asignaste el mazo a ${assigned.join(', ')}.` : null;
      return { done: doneText && nowVisible ? `${doneText} ${ASSIGN_TEXTS.nowVisible}` : doneText, problem: problemText };
    });

  const setExamDate = ({ sectionId, name }: SectionOfDeck, examDate: string | null) =>
    run(async () => {
      await saveAssignment(db, (await client.assignDeck(sectionId, deckId, examDate)).assignment);
      return { done: examDate ? `Guardaste la fecha de examen de ${name}.` : `Quitaste la fecha de examen de ${name}.`, problem: null };
    });

  const unassign = ({ sectionId, name }: SectionOfDeck) =>
    run(async () => {
      try {
        await client.unassignDeck(sectionId, deckId);
      } catch (err) {
        // A retry after a lost answer: it was already unassigned.
        if (!hasCode(err, 'ASSIGNMENT_NOT_FOUND')) throw err;
      }
      await dropAssignment(db, { deckId, sectionId });
      return { done: `Quitaste el mazo de ${name}.`, problem: null };
    });

  return { sections, busy, problem, done, clearProblem: () => setProblem(null), assign, setExamDate, unassign };
}
