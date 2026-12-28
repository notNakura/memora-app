/**
 * @jest-environment node
 */
// "Tus secciones" of Detalle del mazo (18), with the real route and local schema; only the server is fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { decksApi, type DeckDetail } from '../../../services/api/decks';
import { teacherApi } from '../../../services/api/teacher';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
let mockRole: 'teacher' | 'student';
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
let mockPickDate: (event: { type: 'set' }, date: Date) => void;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: ({ onChange }: { onChange: typeof mockPickDate }) => {
    mockPickDate = onChange;
    return null;
  },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({ deckId: '1' }),
  useFocusEffect: () => undefined,
}));
jest.mock('../../shell/useActiveShell', () => ({ useActiveShell: () => mockRole }));
const mockAccess = (fn: (token: string) => unknown) => fn('tok');
jest.mock('../../auth/session', () => ({
  useSession: () => ({
    user: { id: 3, memberships: [{ institutionId: 1, role: mockRole, status: 'active' }] },
    activeInstitutionId: 1,
    withAccess: mockAccess,
  }),
}));

import { localDay } from '../deckList';
import { DeckRoute } from '../routes';
import { ASSIGN_TEXTS } from '../useAssignments';

const inDays = (n: number) => localDay(new Date(Date.now() + n * 86_400_000));
const display = (iso: string) => iso.split('-').reverse().join('/');
const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  });
const press = (name: string) => settle(() => fireEvent.press(screen.getByRole('button', { name })));
const pickDate = async (days: number) => {
  await settle(() => fireEvent.press(screen.getByRole('button', { name: /^Fecha de examen \(opcional\)/ })));
  await settle(() => mockPickDate({ type: 'set' }, new Date(`${inDays(days)}T12:00:00`)));
};
const choose = (name: string) => settle(() => fireEvent.press(screen.getByRole('checkbox', { name })));
const rows = () => mockFixture.all('SELECT section_id, exam_date FROM deck_assignment WHERE deck_id = 1 ORDER BY section_id');

let visibility: DeckDetail['visibility'];
const sync = jest.fn(async () => undefined);
let unregister: () => void;
let assign: jest.SpyInstance;
let unassign: jest.SpyInstance;

beforeEach(async () => {
  mockRole = 'teacher';
  visibility = 'section';
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  // User 3 teaches sections 1 and 2; 3 is of another teacher, 4 is archived and 5 is of another subject.
  mockFixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO academic_term (term_id, institution_id, name, starts_on, ends_on) VALUES (1, 1, '2026-II', '2026-09-01', '2027-02-28');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code, is_archived) VALUES
      (1, 1, 1, 3, 'Sección 1', 'AAAAA1', 0), (2, 1, 1, 3, 'Sección 2', 'AAAAA2', 0), (3, 1, 1, 9, 'Sección 3', 'AAAAA3', 0),
      (4, 1, 1, 3, 'Sección 4', 'AAAAA4', 1), (5, 2, 1, 3, 'Sección 5', 'AAAAA5', 0);
    PRAGMA foreign_keys = ON;`);
  sync.mockClear();
  unregister = registerSyncRunner(sync);
  jest.spyOn(decksApi, 'detail').mockImplementation(async () => ({
    deck: {
      deckId: 1, name: 'Modelo ER', description: null, visibility, subject: { subjectId: 1, name: 'SI III' }, authorName: null, isOwn: true,
      cardCount: 0, isEndorsed: false, sourceDeckId: null, endorsedBy: null, units: [], preview: [],
    },
  }));
  assign = jest.spyOn(teacherApi, 'assignDeck').mockImplementation(async (_t, _i, sectionId, deckId, examDate) => {
    const visibilityChanged = visibility === 'private';
    if (visibilityChanged) visibility = 'section';
    return { assignment: { deckId, sectionId, assignedAt: '2026-12-01T08:00:00', examDate: examDate ?? null }, visibilityChanged };
  });
  unassign = jest.spyOn(teacherApi, 'unassignDeck').mockResolvedValue(undefined);
});
afterEach(() => {
  unregister();
  jest.restoreAllMocks();
});

const show = async () => {
  const view = await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <DeckRoute />
    </SafeAreaProvider>,
  );
  await settle();
  return view;
};
const assigned = (sectionId: number, date: string | null) =>
  mockFixture.raw.prepare('INSERT INTO deck_assignment (deck_id, section_id, exam_date) VALUES (1, ?, ?)').run(sectionId, date);

it('assigns the deck to several sections of that subject; a double tap sends each one once', async () => {
  visibility = 'private';
  await show();
  expect(screen.getByText('Aún no lo has asignado a ninguna.')).toBeTruthy();
  await press('Asignar mazo');
  expect(screen.getByText(/Este mazo es privado/)).toBeTruthy();
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  await choose('Sección 1 · 2026-II');
  await choose('Sección 2 · 2026-II');
  const button = screen.getByRole('button', { name: 'Asignar' });
  await settle(() => {
    fireEvent.press(button);
    fireEvent.press(button);
  });
  expect(assign.mock.calls).toEqual([['tok', 1, 1, 1, undefined], ['tok', 1, 2, 1, undefined]]);
  expect(rows()).toEqual([{ section_id: 1, exam_date: null }, { section_id: 2, exam_date: null }]);
  expect(screen.getByText(`Asignaste el mazo a Sección 1 · 2026-II, Sección 2 · 2026-II. ${ASSIGN_TEXTS.nowVisible}`)).toBeTruthy();
  expect(screen.getAllByText('Sin fecha de examen')).toHaveLength(2);
  // Everything is assigned, and the header no longer says it is private.
  expect(screen.queryByRole('button', { name: 'Asignar mazo' })).toBeNull();
  expect(screen.getByText('Lo ven las personas de tus secciones de esta materia')).toBeTruthy();
  expect(sync).toHaveBeenCalled();
});

it('keeps out only the section that failed, with its reason', async () => {
  assign.mockRejectedValueOnce(new ApiError(404, 'SECTION_NOT_FOUND', 'No encontramos esta sección.'));
  await show();
  await press('Asignar mazo');
  await choose('Sección 1 · 2026-II');
  await choose('Sección 2 · 2026-II');
  await press('Asignar');
  expect(rows()).toEqual([{ section_id: 2, exam_date: null }]);
  expect(screen.getByText('Sección 1 · 2026-II: No encontramos esta sección.')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Sección 1 · 2026-II' })).toBeTruthy();
});

it('without connection it says so and assigns nothing', async () => {
  assign.mockRejectedValue(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
  await show();
  await press('Asignar mazo');
  await choose('Sección 1 · 2026-II');
  await choose('Sección 2 · 2026-II');
  await press('Asignar');
  expect(screen.getByText(ASSIGN_TEXTS.offline)).toBeTruthy();
  expect(assign).toHaveBeenCalledTimes(1);
  expect(rows()).toEqual([]);
});

it('shows the exam date of each section, and removes it', async () => {
  assigned(1, inDays(20));
  assigned(2, inDays(-3));
  await show();
  expect(screen.getByText(`Examen el ${display(inDays(20))}`)).toBeTruthy();
  expect(screen.getByText(`El examen fue el ${display(inDays(-3))}`)).toBeTruthy();
  await press('Cambiar la fecha de examen de Sección 1 · 2026-II');
  await press('Quitar fecha');
  expect(assign).toHaveBeenCalledWith('tok', 1, 1, 1, null);
  expect(rows()[0]).toEqual({ section_id: 1, exam_date: null });
});

it('assigns with an exam date, which cannot be past, and changes it later', async () => {
  await show();
  await press('Asignar mazo');
  await choose('Sección 2 · 2026-II');
  await pickDate(-1);
  expect(screen.getByText('La fecha del examen no puede estar en el pasado.')).toBeTruthy();
  await press('Asignar');
  expect(assign).not.toHaveBeenCalled();
  await pickDate(10);
  await press('Asignar');
  expect(assign).toHaveBeenLastCalledWith('tok', 1, 2, 1, inDays(10));
  expect(screen.getByText(`Examen el ${display(inDays(10))}`)).toBeTruthy();
  await press('Cambiar la fecha de examen de Sección 2 · 2026-II');
  await pickDate(15);
  await press('Guardar fecha');
  expect(assign).toHaveBeenLastCalledWith('tok', 1, 2, 1, inDays(15));
  expect(rows()).toEqual([{ section_id: 2, exam_date: inDays(15) }]);
});

it('says why it failed even if the sheet was closed while it was being sent', async () => {
  assigned(1, null);
  let fail: (err: Error) => void = () => undefined;
  unassign.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
  await show();
  await press('Quitar el mazo de Sección 1 · 2026-II');
  await press('Quitar mazo');
  await press('Cerrar');
  await settle(() => fail(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE)));
  expect(screen.getByText(ASSIGN_TEXTS.offline)).toBeTruthy();
  expect(rows()).toHaveLength(1);
});

it.each(['before', 'after'])('says it in the detail when it failed %s the person opened it again', async (moment) => {
  let fail: (err: Error) => void = () => undefined;
  assign.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
  const first = await show();
  await press('Asignar mazo');
  await choose('Sección 1 · 2026-II');
  await press('Asignar');
  await first.unmount();
  const lose = () => settle(() => fail(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE)));
  if (moment === 'before') await lose();
  const second = await show();
  if (moment === 'after') await lose();
  expect(screen.getByText(`${ASSIGN_TEXTS.left} ${ASSIGN_TEXTS.offline}`)).toBeTruthy();
  expect(ASSIGN_TEXTS.offline).toMatch(/Quizá el cambio sí llegó/);
  // Only once.
  await second.unmount();
  await show();
  expect(screen.queryByText(/Sobre tu último cambio/)).toBeNull();
});

it('asks before unassigning and explains the progress; already unassigned counts as done', async () => {
  assigned(1, null);
  unassign.mockRejectedValue(new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Este mazo ya no está asignado a la sección.'));
  await show();
  await press('Quitar el mazo de Sección 1 · 2026-II');
  expect(screen.getByText(/Su progreso se conserva/)).toBeTruthy();
  expect(unassign).not.toHaveBeenCalled();
  await press('Quitar mazo');
  expect(unassign).toHaveBeenCalledWith('tok', 1, 1, 1);
  expect(rows()).toEqual([]);
  expect(screen.getByText('Quitaste el mazo de Sección 1 · 2026-II.')).toBeTruthy();
});

it('a student does not see these actions', async () => {
  mockRole = 'student';
  await show();
  expect(screen.getByRole('header', { name: 'Modelo ER' })).toBeTruthy();
  expect(screen.queryByText('Tus secciones')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Asignar mazo' })).toBeNull();
});
