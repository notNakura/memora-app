// The bell over the real SQLite schema and a real sync, on the first screen of the teacher and of both administrators.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Membership } from '../../../services/api/client';
import type { SyncApi } from '../../../services/api/sync';
import { syncNow } from '../../../services/sync';
import { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';
import { addNotice } from '../__fixtures__/notices';
import { markRead } from '../notices';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
let mockFocus: () => void = () => undefined;
const mockPush = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: mockPush }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        const previous = mockFocus;
        mockFocus = () => {
          previous();
          effect();
        };
        effect();
      }, [effect]),
  };
});
const mockSession = {
  user: { id: 3, firstNames: 'Ana', lastNames: 'Torres', memberships: [] as Partial<Membership>[] },
  activeInstitutionId: 1,
  withAccess: () => new Promise(() => undefined),
};
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

import { AcademicRoute } from '../../academic/AcademicRoute';
import { AreasRoute } from '../../admin/routes';
import { TeacherDashboardRoute } from '../../teacher/routes';
import { NoticesButton } from '../NoticesButton';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let raw: Awaited<ReturnType<typeof openNodeDb>>['raw'];
beforeEach(async () => {
  jest.clearAllMocks();
  mockFocus = () => undefined;
  const node = await openNodeDb();
  mockDb = node.db;
  raw = node.raw;
});
const bell = (name: string) => screen.findByRole('button', { name });

it('counts the unread notices of the account, again with the focus and after a sync, and opens Avisos once', async () => {
  addNotice(raw, 1);
  addNotice(raw, 2);
  addNotice(raw, 3, { user: 4 });
  await render(<NoticesButton />);
  await fireEvent.press(await bell('Avisos, 2 sin leer'));
  await fireEvent.press(await bell('Avisos, 2 sin leer'));
  expect(mockPush.mock.calls).toEqual([['/notifications']]);

  await markRead(mockDb, 3);
  await act(async () => mockFocus());
  expect(await bell('Avisos')).toBeTruthy();

  const row = { notification_id: 9, user_id: 3, type: 'join_request', title: 'Nueva', body: 'B', link: null, created_at: '2026-12-02T10:00:00', read_at: null };
  const api: SyncApi = { push: async () => ({ results: [], conflicts: 0 }), pull: async () => ({ cursor: 'c', tables: { notification: [row] } }) };
  await act(async () => void (await syncNow({ db: mockDb, api, call: (fn) => fn('t'), userId: 3, device: 'x' })));
  expect(await bell('Avisos, 1 sin leer')).toBeTruthy();
});

it.each([
  ['Panel docente', 'teacher', () => <TeacherDashboardRoute />],
  ['Áreas y administradores', 'institution_admin', () => <AreasRoute />],
  ['Gestión académica of an area', 'area_admin', () => <AcademicRoute role="area_admin" />],
] as const)('is on %s, even while its data does not arrive', async (_, role, Screen) => {
  mockSession.user.memberships = [{ institutionId: 1, institutionName: 'UNERG', role, status: 'active', areaId: 1 }];
  addNotice(raw, 1);
  await render(<SafeAreaProvider initialMetrics={metrics}>{Screen()}</SafeAreaProvider>);
  expect(await bell('Avisos, 1 sin leer')).toBeTruthy();
});
