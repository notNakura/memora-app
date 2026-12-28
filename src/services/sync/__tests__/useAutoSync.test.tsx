import { renderHook } from '@testing-library/react-native';
import type { SyncDeps } from '../syncNow';

const mockSyncNow = jest.fn();
const mockImages = { forgetOtherAccounts: jest.fn(), syncImages: jest.fn(async () => undefined) };
jest.mock('../../cardImages', () => ({
  forgetOtherAccounts: (...args: unknown[]) => mockImages.forgetOtherAccounts(...(args as [])),
  syncImages: (...args: unknown[]) => mockImages.syncImages(...(args as [])),
}));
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

it('an image that never arrives does not hold back the sync, and nothing is downloaded after a failed one', async () => {
  const deps = { userId: 3, call: jest.fn() as SyncDeps['call'], settle: async () => false };
  mockSyncNow.mockResolvedValue({ offline: false });
  mockImages.syncImages.mockReturnValue(new Promise(() => undefined));
  const { result } = await renderHook(() => useAutoSync(deps));
  await expect(result.current()).resolves.toEqual({ offline: false });
  expect(mockImages.forgetOtherAccounts).toHaveBeenCalledWith(3);
  expect(mockImages.syncImages).toHaveBeenCalledWith(expect.anything(), expect.any(Function), 3);
  mockImages.syncImages.mockClear();
  mockSyncNow.mockResolvedValue({ offline: false, error: 'x' });
  await result.current();
  expect(mockImages.syncImages).not.toHaveBeenCalled();
});
