// The attempt whose questions are on screen. Leaving it always stops its clock, so whoever lists it below (Hoy, Evaluar)
// already says that it is paused: otherwise they would say "En curso" for a moment on the way back.
let current: string | null = null;
const listeners = new Set<() => void>();
const change = (next: string | null) => {
  current = next;
  listeners.forEach((listener) => listener());
};

export const isOnScreen = (attemptId: string | null) => attemptId !== null && attemptId === current;
export const showOnScreen = (attemptId: string) => change(attemptId);
/** Once its pause was saved, or could not be: from then on the lists say what the database does. */
export const leaveScreen = (attemptId: string) => {
  if (current === attemptId) change(null);
};
export function onScreenChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
