// What the teacher does from the grades of an assessment (32): export or share them, close it and reopen it.
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../services/api/client';
import type { AssessmentSummary, Grades } from '../../services/api/teacherAssessments';
import { requestSync } from '../../services/sync';
import type { AssessmentsClient } from '../teacher-assessments/client';
import { errorReason } from '../teacher/texts';
import { isClosedFor } from './grant';
import { csvName, saveCsv, shareCsv } from './saveCsv';
import type { Unfinished } from './UnfinishedSheet';

type Message = { tone: 'info' | 'error'; text: string };
export type Work = 'export' | 'share' | 'close' | 'reopen' | 'void';

export const EXPORTED = 'Exportaste las notas. El archivo tiene cédulas y nombres: guárdalo en un lugar privado.';
export const NOT_SAVED = 'No pudimos guardar el archivo. Elige otra carpeta e intenta de nuevo.';
export const NOT_SHARED = 'No pudimos abrir las opciones para compartir. Intenta de nuevo o guarda el archivo en una carpeta.';

type Options = {
  client: Pick<AssessmentsClient, 'grades' | 'gradesCsv' | 'close' | 'reopen' | 'voidAttempt'>;
  grades: Grades;
  onChange: (grades: Grades) => void;
  /** Loads them again without losing what is shown. */
  onRefresh: () => void;
};

export function useGrades({ client, grades, onChange, onRefresh }: Options) {
  const id = grades.assessment.assessmentId;
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState<Work | null>(null);
  /** Changes at once, unlike `busy`: a double tap must not send it twice. */
  const working = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  /** Resolves to whether it was done; `work` answers with what to tell, if anything. */
  const run = async (kind: Work, work: () => Promise<string | null>): Promise<boolean> => {
    if (working.current) return false;
    working.current = true;
    setBusy(kind);
    setMessage(null);
    try {
      const text = await work();
      setMessage(text ? { tone: 'info', text } : null);
      return true;
    } catch (err) {
      setMessage({ tone: 'error', text: errorReason(err) });
      return false;
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  /** When the server says no, it looks at how the assessment is now: a retry after a lost answer finds it already done. */
  const change = async (send: () => Promise<AssessmentSummary>, reached: (now: AssessmentSummary) => boolean) => {
    try {
      const assessment = await send();
      onChange({ ...grades, assessment: { ...grades.assessment, ...assessment } });
      onRefresh();
    } catch (err) {
      const refused = err instanceof ApiError && [400, 404, 409].includes(err.status);
      const now = refused ? await client.grades(id).catch(() => null) : null;
      if (now) onChange(now);
      if (!now || !reached(now.assessment)) throw err;
    }
    void requestSync();
  };

  /** Voids it, or finds that it had already ended or been voided: then it only tells so, with the grades of now. */
  const voidAttempt = async ({ student, attempt: { attemptId } }: Unfinished): Promise<string> => {
    let found: string | null = null;
    try {
      await client.voidAttempt(id, attemptId);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === 'ATTEMPT_FINISHED') found = `${student.name} ya había terminado ese intento: no se anuló.`;
      else if (code === 'ATTEMPT_NOT_FOUND') found = `El intento de ${student.name} ya estaba anulado.`;
      else throw err;
    }
    const students = grades.students.map((s) => (s.unfinishedAttempt?.attemptId === attemptId ? { ...s, unfinishedAttempt: null } : s));
    onChange({ ...grades, students });
    onRefresh();
    if (found) return found;
    const next = isClosedFor(grades.assessment, student) ? 'Para que la presente otra vez, dale otra fecha de cierre.' : 'Ya puede empezar otro.';
    return `Anulaste el intento de ${student.name}.${student.isEnrolled ? ` ${next}` : ''}`;
  };

  /** Gets the file and hands it over to `leave`; null when the person is no longer here to answer the phone's questions. */
  const withCsv = async <T>(leave: (name: string, csv: string) => Promise<T>, problem: string): Promise<T | null> => {
    const csv = await client.gradesCsv(id);
    if (!here.current) return null;
    return leave(csvName(id), csv).catch(() => {
      throw new ApiError(0, 'NOT_SAVED', problem);
    });
  };

  return {
    message,
    busy,
    clearMessage: () => setMessage(null),
    exportCsv: () => run('export', async () => ((await withCsv(saveCsv, NOT_SAVED)) ? EXPORTED : null)),
    /** Nothing to tell afterwards: the phone does not say whether it was sent. */
    shareCsv: () =>
      run('share', async () => {
        await withCsv(shareCsv, NOT_SHARED);
        return null;
      }),
    close: () =>
      run('close', async () => {
        await change(() => client.close(id), (now) => now.phase === 'closed');
        return 'Cerraste la evaluación. Nadie más puede empezarla.';
      }),
    reopen: (closesAt: string) =>
      run('reopen', async () => {
        const isDone = (now: AssessmentSummary) =>
          now.phase === 'open' && now.closesAt !== null && Date.parse(`${now.closesAt}Z`) === Date.parse(closesAt);
        await change(() => client.reopen(id, closesAt), isDone);
        return 'Reabriste la evaluación.';
      }),
    voidAttempt: (target: Unfinished) => run('void', () => voidAttempt(target)),
  };
}
export type GradesActions = ReturnType<typeof useGrades>;
