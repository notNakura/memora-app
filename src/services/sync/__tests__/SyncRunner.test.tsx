import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';
import type { SyncOutcome } from '../syncNow';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 30, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));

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

let node: Awaited<ReturnType<typeof openNodeDb>>;
const setStatus = (id: number, status: 'active' | 'suspended') => node.raw.exec(`UPDATE institution SET status = '${status}' WHERE institution_id = ${id}`);

beforeEach(async () => {
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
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

it('shows the notices of a finished sync', async () => {
  await render(<SyncRunner />);
  expect(screen.toJSON()).toBeNull();
  await act(() => mockFinished?.(outcome(['No se guardó un cambio en tus mazos.']), 7));
  expect(screen.getByText('No se guardó un cambio en tus mazos.')).toBeTruthy();
});

it('does not show the notices of another account that was still syncing', async () => {
  await render(<SyncRunner />);
  await act(() => mockFinished?.(outcome(['Ya no perteneces a UNERG.']), 3));
  expect(screen.toJSON()).toBeNull();
});

describe('the notice of an institution', () => {
  const finish = (o: Partial<SyncOutcome>) => act(async () => mockFinished?.({ ...outcome([]), ...o }, 3));
  const UNERG = 'UNERG está suspendida: puedes consultar sus datos, pero no hacer cambios.';
  const LLANOS = 'Academia Llanos está suspendida: puedes consultar sus datos, pero no hacer cambios.';
  /** What applyPull leaves on the phone and tells. */
  const suspend = (id: number, message: string) => {
    setStatus(id, 'suspended');
    return finish({ notices: [message], accessNotices: [{ message, kind: 'suspended', institutionId: id }], access: { joined: [1, 2] } });
  };
  const remove = (id: number, message: string, joined: number[]) =>
    finish({ notices: [message], accessNotices: [{ message, kind: 'removed', institutionId: id }], access: { joined } });

  beforeEach(() => {
    mockSessionUser = { id: 3 };
  });

  it('with two suspended, each has its own, and the other one stays when one comes back', async () => {
    await render(<SyncRunner />);
    await suspend(1, UNERG);
    await suspend(2, `${LLANOS} Descartamos 1 cambio sin enviar.`);
    expect(screen.getByText(UNERG)).toBeTruthy();
    expect(screen.getByText(`${LLANOS} Descartamos 1 cambio sin enviar.`)).toBeTruthy();
    setStatus(1, 'active');
    await finish({ access: { joined: [1, 2] } });
    expect(screen.queryByText(UNERG)).toBeNull();
    expect(screen.getByText(`${LLANOS} Descartamos 1 cambio sin enviar.`)).toBeTruthy();
    setStatus(2, 'active');
    await finish({ access: { joined: [1, 2] } });
    expect(screen.toJSON()).toBeNull();
  });

  it('with two that removed the person, each has its own, and the other one stays when one comes back', async () => {
    await render(<SyncRunner />);
    await remove(1, 'Ya no perteneces a UNERG.', [2]);
    await remove(2, 'Ya no perteneces a Academia Llanos.', []);
    await finish({ result: 'failed', offline: true, error: 'sin red' });
    expect(screen.getByText('Ya no perteneces a UNERG.')).toBeTruthy();
    expect(screen.getByText('Ya no perteneces a Academia Llanos.')).toBeTruthy();
    await finish({ access: { joined: [1] } });
    expect(screen.queryByText('Ya no perteneces a UNERG.')).toBeNull();
    expect(screen.getByText('Ya no perteneces a Academia Llanos.')).toBeTruthy();
  });

  it('is there again when the application opens with the suspension still on, before any sync and after it', async () => {
    const first = await render(<SyncRunner />);
    await suspend(1, `${UNERG} Descartamos 1 cambio sin enviar.`);
    await first.unmount();
    await render(<SyncRunner />);
    await finish({ result: 'failed', offline: true, error: 'sin red' });
    expect(screen.getByText(UNERG)).toBeTruthy();
    await finish({ access: { joined: [1, 2] } });
    expect(screen.getByText(UNERG)).toBeTruthy();
  });

  it('is not for another account of the phone that is not in that institution, nor for who was refused', async () => {
    setStatus(1, 'suspended');
    mockSessionUser = { id: 7 };
    const other = await render(<SyncRunner />);
    expect(screen.toJSON()).toBeNull();
    await other.unmount();
    mockSessionUser = { id: 3 };
    node.raw.exec("UPDATE membership SET status = 'rejected' WHERE user_id = 3 AND institution_id = 1");
    await render(<SyncRunner />);
    expect(screen.toJSON()).toBeNull();
  });

  it('leaves the other notices in place until a sync brings new ones', async () => {
    await render(<SyncRunner />);
    await finish({ notices: ['Otro aviso.'] });
    await finish({ access: { joined: [1, 2] } });
    expect(screen.getByText('Otro aviso.')).toBeTruthy();
    await suspend(1, UNERG);
    expect(screen.queryByText('Otro aviso.')).toBeNull();
    await finish({ notices: ['Uno nuevo.'] });
    expect(screen.getByText('Uno nuevo.')).toBeTruthy();
    expect(screen.getByText(UNERG)).toBeTruthy();
  });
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

it('takes at most a quarter of the screen, below the status bar, however many notices there are', async () => {
  mockSessionUser = { id: 3 };
  setStatus(1, 'suspended');
  setStatus(2, 'suspended');
  await render(<SyncRunner />);
  await act(async () => undefined);
  const { height } = jest.requireActual<typeof import('react-native')>('react-native').Dimensions.get('window');
  expect(StyleSheet.flatten(screen.getByTestId('sync-notices').props.style)).toMatchObject({ flexGrow: 0, marginTop: 30, maxHeight: height / 4 });
});
