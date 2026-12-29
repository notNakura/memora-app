// An account without an institution (Issue #149) over the real screens, router and SQLite schema: only the session and the phone are doubles.
import { router as appRouter, type Href, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { User } from '../../../services/api/client';
import { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';

import AppIndex from '../../../app/(app)/index';
import Notifications from '../../../app/(app)/notifications';
import Progress from '../../../app/(app)/progress';
import StudentLayout from '../../../app/(app)/student/_layout';
import StudentToday from '../../../app/(app)/student/index';
import StudentDecks from '../../../app/(app)/student/decks';
import StudentAssess from '../../../app/(app)/student/assess';
import StudentProfile from '../../../app/(app)/student/profile';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
let raw: Awaited<ReturnType<typeof openNodeDb>>['raw'];
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined }));
jest.mock('expo-notifications', () => jest.requireActual<typeof import('../../reminders/__fixtures__/phone')>('../../reminders/__fixtures__/phone').notificationsDouble);
jest.mock('expo-haptics', () => ({ selectionAsync: async () => undefined }));

let mockUser: User;
jest.mock('../../auth/session', () => ({
  useSession: () => ({ status: 'signedIn', user: mockUser, signupChoice: 'student', activeInstitutionId: null, activeRole: null, withAccess: () => new Promise(() => undefined) }),
}));

const alone = { id: 3, firstNames: 'Luisa', lastNames: 'Pérez', email: 'luisa@example.com', emailVerified: true, profileComplete: true, onboardingCompleted: true, memberships: [], enrollments: [] } as unknown as User;
const JOIN = 'Unirme a una sección con código';

const Blank = () => null;
const pages = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(app)/index': AppIndex,
  '(app)/notifications': Notifications,
  '(app)/progress': Progress,
  '(app)/join-section': Blank,
  '(app)/deck/new': Blank,
  '(app)/deck/[deckId]/index': Blank,
  '(app)/review': Blank,
  '(app)/student/_layout': StudentLayout,
  '(app)/student/index': StudentToday,
  '(app)/student/decks': StudentDecks,
  '(app)/student/assess': StudentAssess,
  '(app)/student/profile': StudentProfile,
};
const open = async (initialUrl = '/', user: User = alone) => {
  mockUser = user;
  return renderRouter(pages, { initialUrl });
};
const press = (name: string | RegExp, role: 'button' | 'tab' = 'button') => act(async () => fireEvent.press(screen.getByRole(role, { name })));

/** What the person made, and a deck of someone else that must never be seen. */
const addDecks = () =>
  raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (9, 3, NULL, 'Verbos'), (10, 4, NULL, 'De otra persona');
    INSERT INTO card (card_id, deck_id, front, back) VALUES (901, 9, 'house', 'casa'), (902, 10, 'secreto', 'ajeno');
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 9), (4, 10);`);

// Whole journeys: slow while the other suites run.
jest.setTimeout(20_000);

beforeEach(async () => {
  const node = await openNodeDb();
  mockDb = node.db;
  raw = node.raw;
  raw.exec("INSERT INTO app_user (user_id, email) VALUES (3, 'luisa@example.com')");
});

it('starts on Hoy, which offers to make a deck and to join a section', async () => {
  const router = await open();
  expect(await screen.findByRole('button', { name: 'Hacer mi primer mazo' })).toBeTruthy();
  await waitFor(() => expect(router.getPathname()).toBe('/student'));
  await press(JOIN);
  expect(router.getPathname()).toBe('/join-section');
});

it('Hoy, Mazos and Progreso work with their own decks, and never show the ones of someone else', async () => {
  addDecks();
  const router = await open();
  expect(await screen.findByLabelText('Repaso de hoy: 1 tarjeta. 1 nueva')).toBeTruthy();
  expect(screen.getByRole('button', { name: JOIN })).toBeTruthy();

  await press('Mazos', 'tab');
  expect(await screen.findByRole('tab', { name: 'Mis mazos' })).toBeSelected();
  expect(await screen.findByText('Verbos')).toBeTruthy();
  expect(screen.getByText(/Mazo propio/)).toBeTruthy();
  expect(screen.queryByText('De otra persona')).toBeNull();
  expect(screen.getByRole('button', { name: JOIN })).toBeTruthy();
  await press('Institución', 'tab');
  expect(screen.getByText('Aún no estás en una institución')).toBeTruthy();
  expect(screen.getByRole('button', { name: JOIN })).toBeTruthy();

  await press('Hoy', 'tab');
  await press('Ver tu progreso');
  expect(router.getPathname()).toBe('/progress');
  expect(await screen.findByRole('header', { name: 'Tu progreso' })).toBeTruthy();
  expect(screen.queryByText(/Ya no estás en/)).toBeNull();
});

it('Progreso without cards says to make a deck, not that they left an institution', async () => {
  await open('/progress');
  expect(await screen.findByText('Todavía no tienes tarjetas')).toBeTruthy();
});

it('Evaluar explains that it needs a section', async () => {
  await open('/student/assess');
  expect(await screen.findByText('Para evaluarte necesitas una sección')).toBeTruthy();
  expect(screen.getByRole('button', { name: JOIN })).toBeTruthy();
});

it('who is waiting to be let in sees it in Hoy and Evaluar, and studies meanwhile', async () => {
  addDecks();
  const waiting = {
    ...alone,
    memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'pending', areaId: null }],
  } as User;
  await open('/', waiting);
  expect(await screen.findByRole('button', { name: 'Empezar' })).toBeTruthy();
  expect(screen.getByText('Por confirmar')).toBeTruthy();
  await press('Evaluar', 'tab');
  expect(await screen.findByText('Para evaluarte necesitas una sección')).toBeTruthy();
});

it('Avisos and Perfil open', async () => {
  const router = await open('/notifications');
  expect(await screen.findByRole('header', { name: 'Avisos' })).toBeTruthy();
  await act(async () => appRouter.push('/student/profile' as Href));
  expect(router.getPathname()).toBe('/student/profile');
  expect(await screen.findByText('Estudias por tu cuenta')).toBeTruthy();
});
