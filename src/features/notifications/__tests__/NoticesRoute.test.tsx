// Avisos (7) over the real SQLite schema and the real router: only the session and the network are doubles.
import { Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useState } from 'react';
import { Text } from 'react-native';
import { ApiError, authApi, type Membership, type User } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { seedSection } from '../../assessments/__fixtures__/assessments';
import { addNotice } from '../__fixtures__/notices';
import { REFUSED } from '../destinations';

import NotificationsPage from '../../../app/(app)/notifications';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const member = (institutionId: number, role: Membership['role']): Membership => ({ institutionId, institutionName: 'I', role, status: 'active', areaId: null });
const mockSetActive = jest.fn();
let mockUser: User;
jest.mock('../../auth/session', () => ({
  useSession: () => {
    const [user, setUser] = (jest.requireActual<typeof import('react')>('react').useState as typeof useState)(mockUser);
    return {
      user,
      signupChoice: null,
      activeInstitutionId: 1,
      activeRole: 'student',
      setActiveInstitution: mockSetActive,
      withAccess: (call: (token: string) => unknown) => call('tok'),
      applyUser: async (next: User) => setUser(next),
    };
  },
}));

const page = (name: string) => () => <Text>{name}</Text>;
const pages = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  'student/index': page('Inicio'),
  'section/[sectionId]/requests': page('Solicitudes'),
  notifications: NotificationsPage,
};
let raw: Awaited<ReturnType<typeof openNodeDb>>['raw'];

beforeEach(async () => {
  jest.clearAllMocks();
  const node = await openNodeDb();
  mockDb = node.db;
  raw = node.raw;
  seedTwoInstitutions(raw);
  seedSection(raw);
  mockUser = { id: 3, sex: 'female', onboardingCompleted: true, emailVerified: true, profileComplete: true, memberships: [member(1, 'student')] } as User;
});
afterEach(() => jest.restoreAllMocks());

const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }));
  await act(async () => undefined);
};
const unread = () => screen.queryAllByRole('button', { name: /^No leído\./ }).length;

it('explains under the notice what cannot be opened, marks it as read, and marks all of them', async () => {
  addNotice(raw, 1, { title: 'Ya eres profesor', body: 'Tu ingreso como profesor en UNERG fue confirmado.' });
  addNotice(raw, 2, { type: 'new_assessment', title: 'Nueva evaluación: Unidad 2', link: 'evaluar?evaluacion=9' });
  addNotice(raw, 3, { type: 'grade_published', title: 'Nota publicada', link: 'resultados?intento=x' });
  addNotice(raw, 4, { user: 4, title: 'De otra cuenta' });
  const app = await renderRouter(pages, { initialUrl: '/notifications' });
  expect(await screen.findByRole('button', { name: /^No leído\. Ya eres profesora\. Tu ingreso como profesora en UNERG/ })).toBeTruthy();
  expect(unread()).toBe(3);
  expect(screen.queryByText('De otra cuenta')).toBeNull();

  await press(/Nueva evaluación: Unidad 2/);
  expect(await screen.findByText(REFUSED.assessment)).toBeTruthy();
  expect(app.getPathname()).toBe('/notifications');
  expect(unread()).toBe(2);
  // Nothing to open: it is only marked, and the explanation of the other one goes away.
  await press(/Ya eres profesora/);
  expect(unread()).toBe(1);
  expect(screen.queryByText(REFUSED.assessment)).toBeNull();

  await fireEvent.press(screen.getByRole('link', { name: 'Marcar leídos' }));
  await act(async () => undefined);
  expect(unread()).toBe(0);
  expect(screen.queryByRole('link', { name: 'Marcar leídos' })).toBeNull();
});

it('changes institution and role, asking first for an access the session does not know yet', async () => {
  raw.exec("INSERT INTO membership (user_id, institution_id, role, status) VALUES (3, 2, 'teacher', 'active'); UPDATE section SET teacher_id = 3 WHERE section_id = 8");
  addNotice(raw, 1, { type: 'join_request', title: 'Nueva solicitud de ingreso', body: 'Ana Pérez pidió unirse a Inglés 1 · B.', link: 'solicitudes' });
  const me = jest.spyOn(authApi, 'me').mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Sin red'));
  const app = await renderRouter(pages, { initialUrl: '/notifications' });
  await press(/Nueva solicitud/);
  expect(await screen.findByText(/^Tu acceso cambió hace poco\./)).toBeTruthy();
  expect(mockSetActive).not.toHaveBeenCalled();

  me.mockResolvedValue({ user: { ...mockUser, memberships: [member(1, 'student'), member(2, 'teacher')] } });
  await press(/Nueva solicitud/);
  expect(mockSetActive.mock.calls).toEqual([[2, 'teacher']]);
  expect(app.getPathname()).toBe('/section/8/requests');
});

it('says so when there are no notices, and opens Inicio without changing the institution', async () => {
  const app = await renderRouter(pages, { initialUrl: '/notifications' });
  expect(await screen.findByLabelText(/^No tienes avisos\./)).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Marcar leídos' })).toBeNull();
  addNotice(raw, 1, { title: 'Solicitud aprobada', body: 'Ya estás en SI III · A.', link: 'inicio' });
  await app.unmount();
  const again = await renderRouter(pages, { initialUrl: '/notifications' });
  await press(/Solicitud aprobada/);
  expect(again.getPathname()).toBe('/student');
  expect(mockSetActive).not.toHaveBeenCalled();
});
