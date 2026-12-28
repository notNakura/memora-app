import { renderHook } from '@testing-library/react-native';
import type { SyncDeps } from '../syncNow';

const mockSyncNow = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));
jest.mock('../syncNow', () => ({ syncNow: (deps: SyncDeps) => mockSyncNow(deps), syncAfterChange: jest.fn() }));

import { useAutoSync } from '../useAutoSync';

it('a sync still running when another account signs in cannot send anything in its name', async () => {
  mockSyncNow.mockResolvedValue({ offline: false });
  const call = (token: string) => (fn: (token: string) => Promise<unknown>) => fn(token);
  const hook = await renderHook((props: { userId: number; call: ReturnType<typeof call> }) => useAutoSync(props as Parameters<typeof useAutoSync>[0]), {
    initialProps: { userId: 3, call: call('luis') },
  });
  const [luis] = mockSyncNow.mock.calls[0] as [SyncDeps];
  const send = jest.fn(async (token: string) => token);
  await expect(luis.call(send)).resolves.toBe('luis');

  await hook.rerender({ userId: 4, call: call('ana') });
  send.mockClear();
  await expect((async () => luis.call(send))()).rejects.toMatchObject({ code: 'NETWORK' });
  expect(send).not.toHaveBeenCalled();
  const [ana] = mockSyncNow.mock.calls[1] as [SyncDeps];
  await expect(ana.call(send)).resolves.toBe('ana');
});
