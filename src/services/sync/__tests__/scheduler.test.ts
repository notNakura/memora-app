import type { SyncOutcome } from '../syncNow';
import { startAutoSync, type AppStateLike } from '../scheduler';

const outcome = (over: Partial<SyncOutcome> = {}): SyncOutcome => ({
  result: 'success',
  offline: false,
  sent: 0,
  received: 0,
  conflicts: 0,
  rejected: 0,
  notices: [],
  ...over,
});

function fakeAppState() {
  let listener: ((state: string) => void) | null = null;
  const appState: AppStateLike = {
    addEventListener: (_type, l) => {
      listener = l;
      return { remove: () => (listener = null) };
    },
  };
  return { appState, emit: (s: string) => listener?.(s), hasListener: () => listener !== null };
}

const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate'] }));
afterEach(() => jest.useRealTimers());

describe('startAutoSync (app start, back to foreground, retries with backoff; no NetInfo)', () => {
  it('syncs on start and each time the app returns to the foreground', async () => {
    const run = jest.fn(async () => outcome());
    const { appState, emit, hasListener } = fakeAppState();
    const auto = startAutoSync({ run, appState });
    await flush();
    expect(run).toHaveBeenCalledTimes(1);

    emit('background');
    emit('active');
    await flush();
    expect(run).toHaveBeenCalledTimes(2);

    auto.stop();
    expect(hasListener()).toBe(false);
  });

  it('retries with growing delays while offline and stops retrying after a success', async () => {
    const results = [outcome({ result: 'failed', offline: true }), outcome({ result: 'failed', offline: true }), outcome()];
    const run = jest.fn(async () => results.shift() ?? outcome());
    const { appState } = fakeAppState();
    startAutoSync({ run, appState, retryDelaysMs: [1000, 5000] });
    await flush();
    expect(run).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(999);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(5000);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);

    jest.advanceTimersByTime(60_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('syncAfterChange tells the run that the server changed, and a failed one is retried like the others', async () => {
    const results = [outcome(), outcome({ result: 'failed', offline: true }), outcome()];
    const run = jest.fn(async (_afterChange: boolean) => results.shift() ?? outcome());
    const auto = startAutoSync({ run, appState: fakeAppState().appState, retryDelaysMs: [1000] });
    await flush();

    await expect(auto.syncAfterChange()).resolves.toMatchObject({ result: 'failed' });
    expect(run.mock.calls).toEqual([[false], [true]]);

    jest.advanceTimersByTime(1000);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('retries by itself when the server failed, although there is a connection', async () => {
    const results = [outcome({ result: 'partial', retry: true }), outcome()];
    const run = jest.fn(async () => results.shift() ?? outcome());
    startAutoSync({ run, appState: fakeAppState().appState, retryDelaysMs: [1000] });
    await flush();
    jest.advanceTimersByTime(1000);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops when the server keeps failing, until the app is opened again or a sync is asked for', async () => {
    const run = jest.fn(async () => outcome({ result: 'partial', retry: true }));
    const { appState, emit } = fakeAppState();
    const auto = startAutoSync({ run, appState, retryDelaysMs: [1000, 5000] });
    const wait = async () => {
      for (let i = 0; i < 10; i++) {
        await flush();
        jest.advanceTimersByTime(5000);
      }
      await flush();
    };
    await wait();
    expect(run).toHaveBeenCalledTimes(3);
    emit('active');
    await wait();
    expect(run).toHaveBeenCalledTimes(6);
    await auto.syncAfterChange();
    await wait();
    expect(run).toHaveBeenCalledTimes(9);
  });

  it('goes on by itself, less and less often, while there are reviews or attempts to send', async () => {
    let result = outcome({ result: 'failed', retry: true, unsent: true });
    const run = jest.fn(async () => result);
    startAutoSync({ run, appState: fakeAppState().appState, retryDelaysMs: [1000, 5000], serverDownDelaysMs: [60_000, 300_000] });
    await flush();
    let runs = 1;
    for (const delay of [1000, 5000, 60_000, 300_000, 300_000]) {
      jest.advanceTimersByTime(delay - 1);
      await flush();
      expect(run).toHaveBeenCalledTimes(runs);
      jest.advanceTimersByTime(1);
      await flush();
      expect(run).toHaveBeenCalledTimes(++runs);
    }
    // The reviews arrive but a deck does not: its limit is the one that counts now.
    result = outcome({ result: 'partial', retry: true, unsent: false });
    jest.advanceTimersByTime(300_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(++runs);
    jest.advanceTimersByTime(3_600_000);
    await flush();
    expect(run).toHaveBeenCalledTimes(runs);
  });

  it('without connection it never stops, and that time does not count when the server fails later', async () => {
    let result = outcome({ result: 'failed', offline: true, retry: true });
    const run = jest.fn(async () => result);
    startAutoSync({ run, appState: fakeAppState().appState, retryDelaysMs: [1000] });
    const wait = async (times: number) => {
      for (let i = 0; i < times; i++) {
        await flush();
        jest.advanceTimersByTime(1000);
      }
      await flush();
    };
    await wait(10);
    expect(run).toHaveBeenCalledTimes(11);
    result = outcome({ result: 'partial', retry: true });
    await wait(5);
    expect(run).toHaveBeenCalledTimes(13);
  });

  it('two overlapping offline runs leave a single retry', async () => {
    const run = jest.fn(async () => outcome({ result: 'failed', offline: true }));
    const auto = startAutoSync({ run, appState: fakeAppState().appState, retryDelaysMs: [1000, 1000] });
    await auto.syncAfterChange();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(1000);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);
    auto.stop();
  });

  it('syncNow runs a manual sync and returns its outcome', async () => {
    const run = jest.fn(async () => outcome({ received: 4 }));
    const { appState } = fakeAppState();
    const auto = startAutoSync({ run, appState });
    await expect(auto.syncNow()).resolves.toMatchObject({ received: 4 });
  });
});
