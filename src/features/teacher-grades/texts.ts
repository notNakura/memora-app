// Texts of Notas de la evaluación (32).
import type { AssessmentSummary, GradedAttempt, StudentGrade, UnfinishedAttempt } from '../../services/api/teacherAssessments';
import { datesText, fromServer, momentText, STATUS } from '../teacher-assessments/texts';

/** 16.67 -> '16,67'. */
export const decimal = (value: number) => String(value).replace('.', ',');

/** 16.67 -> '16,67/20'. */
export const gradeText = (grade: number) => `${decimal(grade)}/20`;

/** Seconds as the teacher grants them: '10 min', or '90 s' when they are not whole minutes. */
export const durationText = (seconds: number) => (seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`);

export const statusText = (a: AssessmentSummary) => (a.phase === 'closed' ? datesText(a) : `${STATUS[a.phase]} · ${datesText(a)}`);

export const countingOf = ({ attempts, countingAttempt }: StudentGrade): GradedAttempt | null =>
  attempts.find((a) => a.attemptNumber === countingAttempt) ?? null;

/** 'Intento 1 sin terminar · empezó el 14 nov, 8:00 · se le acabó el tiempo el 14 nov, 8:20' */
export function unfinishedText({ attemptNumber, startedAt, timeEndsAt, isTimeUp }: UnfinishedAttempt): string {
  const ends = fromServer(timeEndsAt);
  const time = ends === null ? 'sin límite de tiempo' : `${isTimeUp ? 'se le acabó el tiempo' : 'tiene tiempo hasta'} el ${momentText(ends)}`;
  return `Intento ${attemptNumber} sin terminar · empezó el ${momentText(fromServer(startedAt) as string)} · ${time}`;
}

export type Mark = { tone: 'plan' | 'granted' | 'plain'; text: string };

/** What goes under the name of a student. */
export function marksOf(student: StudentGrade): Mark[] {
  const marks: Mark[] = [];
  if (student.hasPendingPlan) marks.push({ tone: 'plan', text: 'Plan de refuerzo' });
  if (student.extraTimeSec > 0) marks.push({ tone: 'granted', text: `+${durationText(student.extraTimeSec)} concedidos` });
  if (student.unfinishedAttempt) marks.push({ tone: student.unfinishedAttempt.isTimeUp ? 'plan' : 'plain', text: unfinishedText(student.unfinishedAttempt) });
  const closes = fromServer(student.newClosesAt);
  if (closes) marks.push({ tone: 'granted', text: `Su cierre: ${momentText(closes)}` });
  if (countingOf(student)?.isLateSync) marks.push({ tone: 'plain', text: 'Sincronizado tras el cierre · válido' });
  for (const { attemptNumber, grade, isLateSync } of student.attempts) {
    if (attemptNumber === student.countingAttempt) continue;
    marks.push({ tone: 'plain', text: `Intento ${attemptNumber}: nota ${gradeText(grade)}${isLateSync ? ' · sincronizado tras el cierre' : ''}` });
  }
  if (!student.isEnrolled) marks.push({ tone: 'plain', text: 'Ya no está en la sección' });
  return marks;
}

export function studentLabel(student: StudentGrade): string {
  const counting = countingOf(student);
  const result = counting
    ? `nota ${decimal(counting.grade)} sobre 20, ${decimal(counting.masteryPct)} % de aciertos, intento ${counting.attemptNumber}`
    : 'aún no la presenta';
  return [`${student.name}: ${result}`, ...marksOf(student).map((m) => m.text)].join('. ');
}
