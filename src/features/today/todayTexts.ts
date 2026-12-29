import type { DaySummary } from '../review/sessionData';
import { plural, tomorrowText } from '../review/reviewTexts';
import type { PendingElsewhere } from '../assessments/pendingWork';
import type { TodayData } from './todayData';

/** "Buenas tardes, Luis" */
export function greeting(now: Date, firstNames: string | null): string {
  const hour = now.getHours();
  const hello = hour >= 5 && hour < 12 ? 'Buenos días' : hour >= 12 && hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  const name = firstNames?.trim().split(/\s+/)[0];
  return name ? `${hello}, ${name}` : hello;
}

export const inDays = (days: number) => (days === 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`);

/** "Fecha de examen de Inglés 1: en 3 días". It is not an assessment, which has its own card. */
export const examText = (days: number, subjectName?: string) => `Fecha de examen${subjectName ? ` de ${subjectName}` : ''}: ${inDays(days)}`;

export const streakLabel = (days: number) => plural(days, 'día', 'días');

/** "8 nuevas · 5 difíciles · 12 de repaso · unos 12 min", without the parts that are zero. */
export function compositionText({ fresh, difficult, known, minutes }: TodayData['review']): string {
  return [
    ...(fresh ? [plural(fresh, 'nueva', 'nuevas')] : []),
    ...(difficult ? [plural(difficult, 'difícil', 'difíciles')] : []),
    ...(known ? [`${known} de repaso`] : []),
    ...(minutes === null ? [] : [minutes === 1 ? 'cerca de 1 min' : `unos ${minutes} min`]),
  ].join(' · ');
}

/** Only breaks the line between parts, never inside "12 min". */
export const withoutBreaks = (text: string) =>
  text.split(' · ').map((part) => part.replaceAll(' ', '\u00a0')).join(' · ');

export const DONE_TITLE = {
  female: '¡Estás lista por hoy!',
  male: '¡Estás listo por hoy!',
  neutral: '¡Es todo por hoy!',
};
/** Nothing to review, but there is something else to do. */
export const NO_MORE_REVIEWS = 'No tienes más repasos hoy';
/** "1 evaluación y 2 planes de refuerzo" */
export const elsewhereText = ({ assessments, plans }: PendingElsewhere) =>
  [...(assessments ? [plural(assessments, 'evaluación', 'evaluaciones')] : []), ...(plans ? [plural(plans, 'plan de refuerzo', 'planes de refuerzo')] : [])].join(' y ');
export const WELCOME_TITLE = {
  female: '¡Bienvenida!',
  male: '¡Bienvenido!',
  neutral: '¡Te damos la bienvenida!',
};

export function doneText({ reviewed, tomorrow }: DaySummary): string {
  const done = reviewed ? `Hoy repasaste ${plural(reviewed, 'tarjeta', 'tarjetas')}.` : 'No tienes tarjetas por repasar.';
  return `${done} ${tomorrowText(tomorrow)} ${tomorrow ? 'Vuelve entonces.' : 'Las próximas aparecerán aquí.'}`;
}

export const NO_DECKS =
  'Para empezar a repasar necesitas un mazo. Únete a tu sección con el código que te dieron y aquí verás los mazos que asignen.';
export const NO_DECKS_IN_SECTION =
  'Ya estás en una sección, pero todavía no tiene mazos. Cuando asignen uno, aparecerá aquí. Mientras tanto, puedes crear o agregar uno en Mazos.';
