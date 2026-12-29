// The tabs stay mounted when the person changes the active institution: nothing of one may be sent to the other (Issue #80).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const admin = (institutionId: number, institutionName: string) => ({
  ...{ membershipId: institutionId, institutionId, institutionName, role: 'institution_admin', status: 'active' },
});
let mockActive = 1;
const mockUser = { id: 1, memberships: [admin(1, 'UNERG'), admin(2, 'Academia Llanos')] };
const mockWithAccess = (call: (token: string) => unknown) => call('tok');
jest.mock('../../auth/session', () => ({
  useSession: () => ({ user: mockUser, activeInstitutionId: mockActive, withAccess: mockWithAccess }),
}));
const mockFocus = { now: () => undefined as void };
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  // The tab stays mounted: `mockFocus.now` leaves it and comes back.
  useFocusEffect: (effect: () => () => void) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      let leave = effect();
      mockFocus.now = () => {
        leave();
        leave = effect();
      };
      return () => leave();
    }, [effect]);
  },
}));
jest.mock('../../notifications/NoticesButton', () => ({ NoticesButton: () => null }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

import { AreasRoute, ModerationRoute, UsersRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const view = (Route: () => React.ReactNode) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <Route />
  </SafeAreaProvider>
);
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
const row = { line: 2, nationalId: 'V-1', firstNames: 'Ana', lastNames: 'Díaz', email: 'a@x.com', role: 'student', section: null, outcome: 'created', error: null };
const answers: [RegExp, unknown][] = [
  [/roster\/preview/, { roster: { fileName: null, totalRows: 1, created: 1, loaded: 1, errorCount: 0, rows: [row] } }],
  [/roster/, { lastImport: null }],
  [/requests/, { requests: [] }],
  [/members/, { members: [] }],
  [/overview/, { join: { mode: 'open', code: 'ABC234', codeExpiresOn: null }, areas: [], admins: [{ membershipId: 7, userId: 9, name: 'Rosa Marín', email: 'r@x.com', areaId: null, areaName: null }] }],
  [/audit/, { entries: [{ auditId: '1', occurredAt: '2026-12-01T10:00:00', userId: 9, actorName: 'Rosa Marín', action: 'x', tableName: 'y', recordId: '1', oldValue: null, newValue: null }], nextBefore: null }],
];
let mockOnline = false;
/** Institution 2 has no connection: what stays on the screen would be of institution 1. */
const mockFetch = jest.fn((url: string) => {
  if (url.includes('/institutions/2/') && !mockOnline) return Promise.reject(new TypeError('Network request failed'));
  return json(answers.find(([path]) => path.test(url))?.[1] ?? { decks: [], cards: [] });
});

beforeEach(() => {
  mockActive = 1;
  mockOnline = false;
  mockFetch.mockClear();
  globalThis.fetch = mockFetch as unknown as typeof fetch;
});

it('Usuarios forgets the list reviewed for the other institution', async () => {
  const { rerender } = await render(view(UsersRoute));
  await fireEvent.press(await screen.findByRole('button', { name: 'Importar CSV' }));
  await fireEvent.changeText(screen.getByLabelText('Contenido del archivo CSV'), 'cedula;nombres;apellidos;correo\nV-1;Ana;Díaz;a@x.com');
  await fireEvent.press(screen.getByRole('button', { name: 'Vista previa' }));
  expect(await screen.findByRole('button', { name: 'Importar 1 fila válida' })).toBeTruthy();

  mockActive = 2;
  await rerender(view(UsersRoute));
  expect(await screen.findByText('Administrador · Academia Llanos')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Importar 1 fila válida' })).toBeNull();
  mockOnline = true;
  await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Importar CSV' }));
  expect(screen.getByLabelText('Contenido del archivo CSV').props.value).toBe('');
});

it.each([
  ['Áreas y administradores', AreasRoute],
  ['Moderación y bitácora', ModerationRoute],
])('%s does not keep showing the other institution when the new one cannot be loaded', async (_name, Route) => {
  const { rerender } = await render(view(Route));
  expect(await screen.findByText(/Rosa Marín/)).toBeTruthy();
  mockActive = 2;
  await rerender(view(Route));
  expect(await screen.findByText(/Academia Llanos/)).toBeTruthy();
  expect(screen.queryByText(/Rosa Marín/)).toBeNull();
});

it.each([
  ['Áreas', AreasRoute, /overview/],
  ['Usuarios', UsersRoute, /members/],
  ['Moderación', ModerationRoute, /audit/],
] as const)('%s asks again for what other tabs may have changed when the person is back', async (_, Route, path) => {
  await render(view(Route));
  await act(async () => undefined);
  const asked = () => mockFetch.mock.calls.filter(([url]) => path.test(url)).length;
  const first = asked();
  expect(first).toBeGreaterThan(0);
  await act(async () => mockFocus.now());
  expect(asked()).toBeGreaterThan(first);
});
