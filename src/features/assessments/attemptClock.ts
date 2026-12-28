// The clock of an attempt. It is worked out from what is saved, so it goes on with the application closed and only a
// pause stops it (docs/05_logica_fsrs.md, Evaluaciones).
import type { TimeLimits } from './timeLimits';

export type AttemptClock = {
  startedAt: Date;
  /** Since when it is paused; null while it runs. */
  pausedAt: Date | null;
  /** Seconds of the pauses already over (attempt.extra_time_sec). */
  pausedSec: number;
  /** Time spent on the questions already answered: the one on screen started right after them. */
  answeredMs: number;
  limits: TimeLimits;
};

/** Time used so far, without the pauses. */
export const usedMs = ({ startedAt, pausedAt, pausedSec }: AttemptClock, now: Date): number =>
  Math.max(0, (pausedAt ?? now).getTime() - startedAt.getTime() - pausedSec * 1000);

/** The moment when the clock marks `ms`. */
export const momentAt = ({ startedAt, pausedSec }: AttemptClock, ms: number): Date => new Date(startedAt.getTime() + pausedSec * 1000 + ms);

/** Time left, never below zero; null without that limit. */
export function timeLeft(clock: AttemptClock, now: Date): TimeLimits {
  const used = usedMs(clock, now);
  const left = (end: number | null) => (end === null ? null : Math.max(0, end - used));
  const { totalMs, questionMs } = clock.limits;
  return { totalMs: left(totalMs), questionMs: left(questionMs === null ? null : clock.answeredMs + questionMs) };
}

/** "14:32", or "1:05:00" from one hour on. */
export function clockText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}
