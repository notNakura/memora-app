// Extra time or a closing date of their own for one student (RF-42, CU-25): the same checks as memora-api
// src/assessments/exceptions.service.ts. What is left empty stays as it was granted before.
import type { AssessmentSummary, ExceptionInput, StudentGrade } from '../../services/api/teacherAssessments';
import { fromServer, momentText } from '../teacher-assessments/texts';
import { durationText } from './texts';

export const MAX_MINUTES = 600;
export const MAX_REASON = 200;

/** Minutes as they are being written; the date in ISO with zone. */
export type GrantForm = { minutes: string; closesAt: string | null; reason: string };
export type GrantErrors = Partial<Record<keyof GrantForm, string>>;
type Granted = Pick<StudentGrade, 'extraTimeSec' | 'newClosesAt'>;
type Rules = Pick<AssessmentSummary, 'phase' | 'closesAt' | 'totalTimeMin' | 'timePerQuestionSec'>;

export const EMPTY_GRANT: GrantForm = { minutes: '', closesAt: null, reason: '' };
export const isWritten = ({ minutes, closesAt, reason }: GrantForm) => minutes !== '' || closesAt !== null || reason !== '';

/** Without a time limit there is nothing to add minutes to. */
export const hasTimeLimit = ({ totalTimeMin, timePerQuestionSec }: Rules) => totalTimeMin !== null || timePerQuestionSec !== null;

const timeOf = (stored: string | null) => (stored === null ? null : Date.parse(fromServer(stored) as string));

/** Whether this student can no longer start it, and then more minutes are of no use. */
export const isClosedFor = ({ phase, closesAt }: Rules, { newClosesAt }: Granted, now = Date.now()) =>
  (phase === 'closed' || (timeOf(closesAt) ?? 0) <= now) && (timeOf(newClosesAt) ?? 0) <= now;

export function checkGrant({ minutes, closesAt, reason }: GrantForm, rules: Rules, granted: Granted, now = Date.now()): GrantErrors {
  const errors: GrantErrors = {};
  const hasMinutes = hasTimeLimit(rules) && minutes !== '';
  const everyone = timeOf(rules.closesAt);
  if (hasMinutes && !(/^\d+$/.test(minutes) && Number(minutes) <= MAX_MINUTES)) {
    errors.minutes = `Escribe los minutos con un número entero, hasta ${MAX_MINUTES}.`;
  } else if (hasMinutes && Number(minutes) === 0 && !closesAt && !granted.newClosesAt) {
    errors.minutes = 'Escribe cuántos minutos le das.';
  }
  if (closesAt && Date.parse(closesAt) <= now) errors.closesAt = 'Esa fecha ya pasó: elige una posterior.';
  else if (closesAt && everyone !== null && Date.parse(closesAt) <= everyone) {
    errors.closesAt = 'Elige una fecha posterior al cierre de la evaluación.';
  } else if (!closesAt && isClosedFor(rules, granted, now)) {
    errors.closesAt = 'Para este estudiante ya cerró: elige hasta cuándo puede presentarla.';
  } else if (!closesAt && !hasMinutes) {
    if (hasTimeLimit(rules)) errors.minutes = 'Escribe los minutos o elige una fecha de cierre.';
    else errors.closesAt = 'Elige la fecha de cierre.';
  }
  if (!reason.trim()) errors.reason = 'Escribe el motivo.';
  return errors;
}

/** A form that passed checkGrant. */
export const grantOf = ({ minutes, closesAt, reason }: GrantForm, rules: Rules): ExceptionInput => ({
  ...(hasTimeLimit(rules) && minutes !== '' ? { extraTimeSec: Number(minutes) * 60 } : {}),
  ...(closesAt ? { newClosesAt: closesAt } : {}),
  reason: reason.trim(),
});

/** '+10 min y cierre propio el 14 nov, 8:00'; null when nothing was granted. */
export function grantedText({ extraTimeSec, newClosesAt }: Granted): string | null {
  const closes = fromServer(newClosesAt);
  const parts = [extraTimeSec > 0 ? `+${durationText(extraTimeSec)}` : null, closes ? `cierre propio el ${momentText(closes)}` : null];
  return parts.filter(Boolean).join(' y ') || null;
}
