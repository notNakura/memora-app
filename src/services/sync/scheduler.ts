// When to sync, without a NetInfo dependency. On start, every time the app returns to the foreground, on demand, and after a
// run without connection or in which the server failed, with growing delays until one succeeds.
import { AppState } from 'react-native';
import type { SyncOutcome } from './syncNow';

export type AppStateLike = {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
};

export const DEFAULT_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];

export function startAutoSync({
  run,
  appState = AppState as unknown as AppStateLike,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
}: {
  /** `afterChange`: the server just changed, so a run already in progress is not enough. */
  run: (afterChange: boolean) => Promise<SyncOutcome>;
  appState?: AppStateLike;
  retryDelaysMs?: number[];
}) {
  let stopped = false;
  let retries = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const attempt = async (afterChange: boolean): Promise<SyncOutcome> => {
    clearTimer();
    const outcome = await run(afterChange);
    if (stopped) return outcome;
    clearTimer(); // Another attempt may have scheduled its retry meanwhile.
    if (outcome.offline || outcome.retry) {
      const delay = retryDelaysMs[Math.min(retries, retryDelaysMs.length - 1)];
      retries += 1;
      timer = setTimeout(() => void syncNow(), delay);
    } else {
      retries = 0;
    }
    return outcome;
  };
  const syncNow = () => attempt(false);

  const subscription = appState.addEventListener('change', (state) => {
    if (state === 'active') void syncNow();
  });
  void syncNow();

  return {
    /** Manual sync ("Sincronizar ahora"); never throws. */
    syncNow,
    /** After joining or leaving on the server; retried like the others. Never throws. */
    syncAfterChange: () => attempt(true),
    stop() {
      stopped = true;
      clearTimer();
      subscription.remove();
    },
  };
}
