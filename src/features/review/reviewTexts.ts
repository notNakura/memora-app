import type { RatingPreview } from '../../services/review';

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "en 10 min" for a card that comes back today, "en 4 días" for the rest. `from`: when it was answered. */
export function intervalText({ intervalDays, dueAt }: Pick<RatingPreview, 'intervalDays' | 'dueAt'>, from: Date): string {
  if (intervalDays > 0) return `en ${plural(intervalDays, 'día', 'días')}`;
  return `en ${Math.max(1, Math.round((dueAt.getTime() - from.getTime()) / 60_000))} min`;
}

export function secondsText(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
}

export const timeText = (ms: number, averageMs: number | null) =>
  `Respondiste en ${secondsText(ms)}` + (averageMs ? ` · tu promedio con esta tarjeta es ${secondsText(averageMs)}` : '');

export const tomorrowText = (n: number) =>
  n === 0 ? 'Mañana no tienes tarjetas pendientes.' : `Mañana te ${n === 1 ? 'espera' : 'esperan'} ${plural(n, 'tarjeta', 'tarjetas')}.`;
