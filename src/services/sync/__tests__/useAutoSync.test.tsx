import { renderHook } from '@testing-library/react-native';
import type { SyncDeps } from '../syncNow';

const mockSyncNow = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));
jest.mock('../syncNow', () => ({ syncNow: (deps: SyncDeps) => mockSyncNow(deps), syncAfterChange: jest.fn() }));

import { useAutoSync } from '../useAutoSync';

it('every call says whose sync it is, so the session refuses one still running when another account signs in', async () => {
  mockSyncNow.mockResolvedValue({ offline: false });
  const call = jest.fn(async (fn: (token: string) => Promise<unknown>, _userId: number) => fn('token'));
  const hook = await renderHook((props: { userId: number }) => useAutoSync({ ...props, call: call as SyncDeps['call'], settle: async () => false }), {
    initialProps: { userId: 3 },
  });
  await hook.rerender({ userId: 4 });
  const [[luis], [ana]] = mockSyncNow.mock.calls as [SyncDeps][];
  const send = jest.fn(async (token: string) => token);
  await luis.call(send, luis.userId);
  await ana.call(send, ana.userId);
  expect(call.mock.calls).toEqual([[send, 3], [send, 4]]);
});
