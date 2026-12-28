import { dayNumber, localDay } from '../../services/review/dates';
import { plural, secondsText } from '../review/reviewTexts';
import { shortDate } from '../teacher/texts';
import type { AssessmentSummary } from './assessmentList';

/** "6:05 p. m." */
export function hourText(at: Date): string {
  const hour = at.getHours() % 12 || 12;
  return `${hour}:${String(at.getMinutes()).padStart(2, '0')} ${at.getHours() < 12 ? 'a. m.' : 'p. m.'}`;
}

/** "hoy a las 6:00 p. m.", "mañana a las 8:00 a. m.", "en 3 días" or, once past, "el 12 dic". */
export function momentText(at: Date, now: Date): string {
  const days = dayNumber(localDay(at)) - dayNumber(localDay(now));
  if (days < 0) return `el ${shortDate(localDay(at))}`;
  if (days > 1) return `en ${days} días`;
  return `${days === 0 ? 'hoy' : 'mañana'} a las ${hourText(at)}`;
}

const closingText = ({ closesAt }: AssessmentSummary, now: Date) =>
  closesAt === null ? 'sin fecha de cierre' : `${closesAt <= now ? 'cerró' : 'cierra'} ${momentText(closesAt, now)}`;

/** "Pendiente · cierra en 3 días" */
export function phaseText(assessment: AssessmentSummary, now: Date): string {
  const closing = closingText(assessment, now);
  switch (assessment.phase) {
    case 'open':
      return `Pendiente · ${closing}`;
    case 'upcoming':
      return `Pendiente · abre ${momentText(assessment.opensAt!, now)} · ${closing}`;
    case 'in_progress':
      return `${assessment.isPaused ? 'En pausa' : 'En curso'} · ${closing}`;
    case 'presented':
      return `Presentada ${momentText(assessment.finishedAt!, now)} · ${closing}`;
    case 'closed':
      return `Sin presentar · ${closing}`;
  }
}

export const durationText = (ms: number) =>
  ms >= 60_000 && ms % 60_000 === 0 ? plural(ms / 60_000, 'minuto', 'minutos') : secondsText(ms);

/** "10 preguntas · 20 minutos · 1 minuto por pregunta · dominio mínimo 80 %" */
export function factsText({ questionCount, limits: { totalMs, questionMs }, minMastery }: AssessmentSummary): string {
  return [
    plural(questionCount, 'pregunta', 'preguntas'),
    ...(totalMs === null ? [] : [durationText(totalMs)]),
    ...(questionMs === null ? [] : [`${durationText(questionMs)} por pregunta`]),
    ...(totalMs === null && questionMs === null ? ['sin límite de tiempo'] : []),
    `dominio mínimo ${minMastery}\u00a0%`,
  ].join(' · ');
}

export const ADJUSTED = 'La fecha o el tiempo están ajustados para ti.';

export const CLOCK_RUNNING = 'El tiempo sigue corriendo.';
export const ELSEWHERE = 'La empezaste en otro teléfono. Termínala allí.';
export const refusalText = (reason: string) => `Tu intento no se aceptó. ${reason}`;
