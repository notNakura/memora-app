// Inicio (6) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, type Sex } from '../../../services/api/client';
import { recordReview } from '../../../services/review';
import { syncNow } from '../../../services/sync';
import { addAssessment, seedSection } from '../../assessments/__fixtures__/assessments';
import { startAttempt } from '../../assessments/attempts';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockRouter = { push: jest.fn(), navigate: jest.fn() };
let mockFocus: () => void = () => undefined;
let mockSex: Sex | null = null;
const mockSetActive = jest.fn(async () => undefined);
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null }));
jest.mock('expo-notifications', () => jest.requireActual<typeof import('../../reminders/__fixtures__/phone')>('../../reminders/__fixtures__/phone').notificationsDouble);
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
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
const mockMemberships = [1, 2].map((institutionId) => ({ institutionId, institutionName: ['UNERG', 'Academia Llanos'][institutionId - 1], role: 'student', status: 'active', areaId: null }));
jest.mock('../../auth/session', () => ({
  useSession: () => {
    const { useMemo } = jest.requireActual<typeof import('react')>('react');
    const user = useMemo(() => ({ id: 3, firstNames: 'Luisa', sex: mockSex, memberships: mockMemberships }), []);
    return { user, activeInstitutionId: 1, setActiveInstitution: mockSetActive };
  },
}));

import { ASKABLE, phone } from '../../reminders/__fixtures__/phone';
import { TodayRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let raw: Awaited<ReturnType<typeof openNodeDb>>['raw'];

beforeEach(async () => {
  jest.clearAllMocks();
  phone.reset();
  mockFocus = () => undefined;
  mockSex = null;
  const node = await openNodeDb();
  mockDb = node.db;
  raw = node.raw;
  seedTwoInstitutions(raw);
  raw.exec('PRAGMA foreign_keys = OFF; INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 1), (3, 2)');
});

const open = () =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <TodayRoute />
    </SafeAreaProvider>,
  );

it('shows the review of the day, opens it once on a double tap, and is up to date on the way back', async () => {
  await open();
  expect(await screen.findByLabelText('Repaso de hoy: 2 tarjetas. 2 nuevas')).toBeTruthy();
  expect(screen.getByRole('header', { name: /^Buen(os|as) (días|tardes|noches), Luisa$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Racha: 0 días' })).toBeTruthy();

  expect(screen.getByRole('button', { name: 'Avisos' })).toBeTruthy();

  const start = screen.getByRole('button', { name: 'Empezar' });
  await fireEvent.press(start);
  await fireEvent.press(start);
  expect(mockRouter.push.mock.calls).toEqual([['/review']]);

  await recordReview(mockDb, { studentId: 3, cardId: 10, rating: 4, responseTimeMs: 4000, now: new Date() });
  await act(async () => mockFocus());
  expect(await screen.findByLabelText('Repaso de hoy: 1 tarjeta. 1 nueva · cerca de 1 min')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Racha: 1 día' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Empezar' }));
  expect(mockRouter.push).toHaveBeenCalledTimes(2);
});

it('lists the decks of the active institution and opens one or all of them', async () => {
  await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Modelo ER. Aún sin repasar' }));
  expect(mockRouter.push.mock.calls).toEqual([['/deck/1']]);
  expect(screen.queryByText('Verbos')).toBeNull();
  await act(async () => mockFocus());
  await fireEvent.press(screen.getByRole('button', { name: 'Ver tu progreso' }));
  expect(mockRouter.push).toHaveBeenLastCalledWith('/progress');
  await fireEvent.press(screen.getByRole('link', { name: 'Ver todos' }));
  expect(mockRouter.navigate).toHaveBeenCalledWith('/student/decks');
});

it('invites to turn the reminder on after everything else, and not while there is nothing to study', async () => {
  phone.permission = ASKABLE;
  await open();
  expect(await screen.findByText('¿Te recordamos tus repasos?')).toBeTruthy();
  expect(screen.getAllByRole('header').map((header) => header.props.children)).toEqual([
    expect.stringMatching(/^Buen/),
    'Tus mazos',
    '¿Te recordamos tus repasos?',
  ]);
  raw.exec('UPDATE card SET is_active = 0; DELETE FROM deck_subscription');
  await act(async () => mockFocus());
  expect(await screen.findByText('¡Te damos la bienvenida!')).toBeTruthy();
  expect(screen.queryByText('¿Te recordamos tus repasos?')).toBeNull();
});

it.each([
  ['female', '¡Estás lista por hoy!', '¡Bienvenida!'],
  ['male', '¡Estás listo por hoy!', '¡Bienvenido!'],
  [null, '¡Es todo por hoy!', '¡Te damos la bienvenida!'],
] as const)('without cards or without decks says what to do (sex: %s)', async (sex, done, welcome) => {
  mockSex = sex;
  raw.exec('UPDATE card SET is_active = 0');
  await open();
  expect(await screen.findByText(done)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Empezar' })).toBeNull();

  raw.exec('DELETE FROM deck_subscription');
  await act(async () => mockFocus());
  expect(await screen.findByText(welcome)).toBeTruthy();
  expect(screen.queryByText('Tus mazos')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Unirme a una sección' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/join-section');
});

it('who is already in a section without decks is not told to join one', async () => {
  raw.exec(`UPDATE card SET is_active = 0; DELETE FROM deck_subscription;
    INSERT INTO section (section_id, subject_id, term_id, name, join_code) VALUES (7, 1, 1, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (7, 3, 'active');`);
  await open();
  expect(await screen.findByText(/^Ya estás en una sección, pero todavía no tiene mazos\./)).toBeTruthy();
  expect(screen.queryByText(/Únete a tu sección/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unirme a una sección' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Ir a Mazos' }));
  expect(mockRouter.navigate).toHaveBeenCalledWith('/student/decks');
});

it.each([
  ['there is no connection', new ApiError(0, 'NETWORK', 'x'), /Revisa tu conexión/],
  ['the server fails', new ApiError(500, 'INTERNAL', 'x'), /el servidor de Memora tuvo un problema/],
])('when nothing could be downloaded because %s, it says so and the notices can still be opened', async (_, error, message) => {
  raw.exec('DELETE FROM membership');
  const fail = () => Promise.reject(error);
  await syncNow({ db: mockDb, api: { push: fail, pull: fail }, call: (fn) => fn('t'), userId: 3, device: 'Web' });
  await open();
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Avisos' })).toBeTruthy();
});

const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 19);
/** Section 7 with one assessment that can be presented now, and nothing to review. */
const withAssessment = () => {
  seedSection(raw);
  raw.exec('UPDATE card SET is_active = 0');
  addAssessment(raw, 1, { title: 'Unidad 2', opensAt: iso(-24), closesAt: iso(48) });
};

it('the streak opens Progreso', async () => {
  await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Racha: 0 días' }));
  expect(mockRouter.push.mock.calls).toEqual([['/progress']]);
});

it('shows an open assessment and does not say that everything is done while it is not presented', async () => {
  mockSex = 'male';
  withAssessment();
  await open();
  expect(await screen.findByRole('header', { name: 'Pendiente en Evaluar' })).toBeTruthy();
  expect(screen.getByText('No tienes más repasos hoy')).toBeTruthy();
  expect(screen.queryByText('¡Estás listo por hoy!')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Empezar Unidad 2' }));
  expect(mockRouter.push.mock.calls).toEqual([['/assessment/1']]);

  raw.exec(`UPDATE assessment SET closes_at = '${iso(-1)}'`);
  await act(async () => mockFocus());
  expect(await screen.findByText('¡Estás listo por hoy!')).toBeTruthy();
  expect(screen.queryByText('Pendiente en Evaluar')).toBeNull();
});

it('goes on with one touch with the assessment that was left halfway', async () => {
  withAssessment();
  const started = await startAttempt(mockDb, { studentId: 3, assessmentId: 1, now: new Date() });
  await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Continuar Unidad 2' }));
  await act(async () => undefined);
  expect(mockRouter.push.mock.calls).toEqual([[`/attempt/${(started as { attemptId: string }).attemptId}`]]);
});

it('shows the reinforcement plan with cards left; nothing of a suspended institution', async () => {
  withAssessment();
  raw.exec(`UPDATE card SET is_active = 1 WHERE card_id = 12;
    INSERT INTO attempt (attempt_id, assessment_id, student_id, attempt_number, started_at, finished_at, started_here) VALUES ('mine', 1, 3, 1, '${iso(-2)}', '${iso(-1)}', 1);
    INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at) VALUES (3, 12, 'review', 30, 5, '${iso(-1)}', '${iso(240)}');`);
  await open();
  await fireEvent.press(await screen.findByRole('button', { name: 'Empezar refuerzo: Unidad 2' }));
  expect(mockRouter.push.mock.calls).toEqual([['/reinforcement/mine']]);
  expect(screen.queryByText('¡Es todo por hoy!')).toBeNull();

  raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await act(async () => mockFocus());
  await screen.findByText('¡Es todo por hoy!');
  expect(screen.queryByText('Pendiente en Evaluar')).toBeNull();
});

it('names the exam date, which is not an assessment', async () => {
  const day = new Date(Date.now() + 3 * 86_400_000);
  const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  raw.exec(`UPDATE deck_subscription SET exam_date = '${date}' WHERE deck_id = 1`);
  await open();
  expect(await screen.findByText(/^Fecha de examen de .+: en 3 días$/)).toBeTruthy();
  expect(screen.getByText('Fecha de examen: en 3 días')).toBeTruthy();
});

it('what is left in another institution is told with its name, and one touch goes there', async () => {
  mockSex = 'male';
  seedSection(raw);
  raw.exec('UPDATE card SET is_active = 0');
  addAssessment(raw, 1, { title: 'Verbos', section: 8, deck: 2, opensAt: iso(-24), closesAt: iso(48) }, [20]);
  await open();
  expect(await screen.findByRole('header', { name: 'Pendiente en otra institución' })).toBeTruthy();
  expect(screen.getByText('Academia Llanos')).toBeTruthy();
  expect(screen.getByText('1 evaluación. Al ir, pasas a esta institución.')).toBeTruthy();
  expect(screen.queryByText('¡Estás listo por hoy!')).toBeNull();
  expect(screen.queryByText('Pendiente en Evaluar')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Ir a Evaluar de Academia Llanos' }));
  expect(mockSetActive).toHaveBeenCalledWith(2, 'student');
  expect(mockRouter.navigate).toHaveBeenCalledWith('/student/assess');

  raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 2");
  await act(async () => mockFocus());
  expect(await screen.findByText('¡Estás listo por hoy!')).toBeTruthy();
  expect(screen.queryByText('Academia Llanos')).toBeNull();
});
