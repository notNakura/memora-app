import { act, render, screen } from '@testing-library/react-native';
import type { SyncOutcome } from '../syncNow';

let mockFinished: ((o: SyncOutcome, userId: number) => void) | null = null;
jest.mock('../useAutoSync', () => ({ useAutoSync: jest.fn() }));
jest.mock('../syncNow', () => ({
  onSyncFinished: (listener: (o: SyncOutcome, userId: number) => void) => {
    mockFinished = listener;
    return () => {
      mockFinished = null;
    };
  },
}));

jest.mock('../../../features/assessments/attempts', () => ({ settleAttempts: jest.fn() }));

const mockWithAccess = jest.fn();
const mockRefreshUser = jest.fn(async () => undefined);
let mockSessionUser: { id: number } | null = { id: 7 };
jest.mock('../../../features/auth/session', () => ({
  useSession: () => ({ user: mockSessionUser, withAccess: mockWithAccess, refreshUser: mockRefreshUser }),
}));

import { SyncRunner } from '../SyncRunner';
import { useAutoSync } from '../useAutoSync';

const mockUseAutoSync = useAutoSync as jest.Mock;

const outcome = (notices: string[]): SyncOutcome => ({
  result: 'success',
  offline: false,
  sent: 0,
  received: 0,
  conflicts: 0,
  rejected: 0,
  notices,
});

beforeEach(() => {
  mockUseAutoSync.mockClear();
  mockRefreshUser.mockClear();
  mockSessionUser = { id: 7 };
});

it('starts automatic sync for the signed-in user with the session access helper', async () => {
  await render(<SyncRunner />);
  expect(mockUseAutoSync).toHaveBeenCalledWith({ userId: 7, call: mockWithAccess, settle: expect.any(Function) });
});

it('passes no user when nobody is signed in', async () => {
  mockSessionUser = null;
  await render(<SyncRunner />);
  expect(mockUseAutoSync).toHaveBeenCalledWith({ userId: null, call: mockWithAccess, settle: expect.any(Function) });
});

it('shows the notices of a finished sync (suspended or removed institutions)', async () => {
  await render(<SyncRunner />);
  expect(screen.queryByText(/suspendida/)).toBeNull();
  await act(() => mockFinished?.(outcome(['La institución UNERG está suspendida: sus datos quedan en solo lectura.']), 7));
  expect(screen.getByText('La institución UNERG está suspendida: sus datos quedan en solo lectura.')).toBeTruthy();
});

it('does not show the notices of another account that was still syncing', async () => {
  await render(<SyncRunner />);
  await act(() => mockFinished?.(outcome(['Ya no perteneces a UNERG.']), 3));
  expect(screen.toJSON()).toBeNull();
});

it('shows nothing for a sync without notices', async () => {
  await render(<SyncRunner />);
  await act(() => mockFinished?.(outcome([]), 7));
  expect(screen.toJSON()).toBeNull();
});

it('reads who the person is again after a sync of theirs that reached the server', async () => {
  await render(<SyncRunner />);
  await act(() => mockFinished?.({ ...outcome([]), result: 'failed', offline: true, error: 'sin red' }, 7));
  await act(() => mockFinished?.(outcome([]), 3));
  expect(mockRefreshUser).not.toHaveBeenCalled();
  await act(() => mockFinished?.(outcome([]), 7));
  expect(mockRefreshUser).toHaveBeenCalledTimes(1);
});
