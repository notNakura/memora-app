// When to sync, without a NetInfo dependency. On start, every time the app returns to the foreground, on demand, and after a
// run without connection or in which the server failed, with growing delays until one succeeds. Without connection it goes on
// with the last delay. A server that keeps failing is tried less and less often while there are reviews, attempts or other
// changes to send; with only drafts of decks, it is left alone until the next opening or request.
import { AppState } from 'react-native';
import type { SyncOutcome } from './syncNow';

export type AppStateLike = {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
};

export const DEFAULT_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];
/** After those, for a server that is still failing: 15 min, 30 min and then every hour. */
export const SERVER_DOWN_DELAYS_MS = [900_000, 1_800_000, 3_600_000];
const nth = (delays: number[], n: number) => delays[Math.min(n, delays.length - 1)];

export function startAutoSync({
  run,
  appState = AppState as unknown as AppStateLike,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  serverDownDelaysMs = SERVER_DOWN_DELAYS_MS,
}: {
  /** `afterChange`: the server just changed, so a run already in progress is not enough. */
  run: (afterChange: boolean) => Promise<SyncOutcome>;
  appState?: AppStateLike;
  retryDelaysMs?: number[];
  serverDownDelaysMs?: number[];
}) {
  let stopped = false;
  let retries = 0;
  /** Runs in a row in which the server failed: each one may send a whole deck again. */
  let serverFailures = 0;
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
      if (!outcome.offline) serverFailures += 1;
      const extra = outcome.offline ? 0 : serverFailures - retryDelaysMs.length;
      if (extra > 0 && !outcome.unsent) return outcome;
      const delay = extra > 0 ? nth(serverDownDelaysMs, extra - 1) : nth(retryDelaysMs, retries);
      retries += 1;
      timer = setTimeout(() => void attempt(false), delay);
    } else {
      retries = 0;
      serverFailures = 0;
    }
    return outcome;
  };
  /** Opening the app or asking for a sync: a server that was failing is tried again. */
  const request = (afterChange: boolean) => {
    serverFailures = 0;
    return attempt(afterChange);
  };
  const syncNow = () => request(false);

  const subscription = appState.addEventListener('change', (state) => {
    if (state === 'active') void syncNow();
  });
  void syncNow();

  return {
    /** Manual sync ("Sincronizar ahora"); never throws. */
    syncNow,
    /** After joining or leaving on the server; retried like the others. Never throws. */
    syncAfterChange: () => request(true),
    stop() {
      stopped = true;
      clearTimer();
      subscription.remove();
    },
  };
}
