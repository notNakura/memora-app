// Dar tiempo extra with a fake server.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import type { AssessmentSummary } from '../../../services/api/teacherAssessments';
import { summary } from '../../teacher-assessments/__fixtures__/assessments';
import { attempt, grades, student } from '../__fixtures__/grades';

jest.setTimeout(20_000);

let mockParams: Record<string, string>;
let mockUnsaved: boolean;
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn() };
const mockSession = {
  user: { id: 2, memberships: [{ institutionId: 1, role: 'teacher', status: 'active' }] },
  activeInstitutionId: 1,
  withAccess: (call: (token: string) => unknown) => call('tok'),
};
jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: (prevent: boolean) => {
    mockUnsaved = prevent;
  },
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('../../../services/sync', () => ({ requestSync: async () => undefined }));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

import { teacherAssessmentsApi as api } from '../../../services/api/teacherAssessments';
import { OFFLINE } from '../../teacher-assessments/client';
import { MINUTES_NOT_ENOUGH, NOT_CHECKED } from '../ExtraTimeScreen';
import { ExtraTimeRoute } from '../routes';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const press = (name: string | RegExp) => settle(() => fireEvent.press(screen.getByRole('button', { name })));
const write = (label: string, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
const offline = () => new ApiError(0, 'NETWORK', 'sin red');
const OPEN = { status: 'published', phase: 'open', closesAt: '2099-01-18T03:59:00', totalTimeMin: 30 } as const;
const UNIT_2 = summary({ ...OPEN, title: 'Unidad 2' });
const UNIT_3 = summary({ ...OPEN, assessmentId: 41, title: 'Unidad 3' });
const CARLA = student(3, 'Carla Rojas', [attempt(1, 50, 10)]);
const granted = (over = {}) => ({ exception: { ...CARLA, reason: 'Reposo', grantedAt: '2027-01-10T12:00:00', extraTimeSec: 600, ...over } });

let grant: jest.SpyInstance;
let load: jest.SpyInstance;
const show = async (assessments: AssessmentSummary[], assessment = '40') => {
  mockParams = { sectionId: '1', studentId: '3', assessment };
  jest.spyOn(api, 'list').mockResolvedValue({ assessments });
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ExtraTimeRoute />
    </SafeAreaProvider>,
  );
  await settle();
};
beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  load = jest.spyOn(api, 'grades').mockResolvedValue(grades(OPEN, [CARLA]));
  grant = jest.spyOn(api, 'grant').mockResolvedValue(granted());
});

it('grants the minutes with their reason, once, and shows what the student has now', async () => {
  await show([UNIT_2]);
  expect(screen.getByText('Ya la presentó: nota 10/20, intento 1.')).toBeTruthy();
  await press('Conceder');
  expect(screen.getByText('Escribe el motivo.')).toBeTruthy();
  expect(grant).not.toHaveBeenCalled();
  await write('Tiempo extra (minutos)', '10');
  await write('Motivo', ' Reposo ');
  load.mockResolvedValue(grades(OPEN, [{ ...CARLA, extraTimeSec: 600 }]));
  expect(mockUnsaved).toBe(true);
  const confirm = screen.getByRole('button', { name: 'Conceder' });
  await settle(() => {
    fireEvent.press(confirm);
    fireEvent.press(confirm);
  });
  expect(grant.mock.calls).toEqual([['tok', 1, 40, 3, { extraTimeSec: 600, reason: 'Reposo' }]]);
  expect(screen.getByText(/^Listo\. Carla Rojas lo verá/)).toBeTruthy();
  expect(screen.getByText('Ya tiene +10 min. Lo que dejes vacío queda igual.')).toBeTruthy();
  expect(mockUnsaved).toBe(false);
});

it('gives a closing date of their own when it closed for everybody', async () => {
  const closed = { ...OPEN, status: 'closed', phase: 'closed', closesAt: '2026-01-18T03:59:00' } as const;
  load.mockResolvedValue(grades(closed, [CARLA]));
  await show([summary(closed)]);
  await write('Motivo', 'Reposo');
  await press('Conceder');
  expect(screen.getByText(/^Para este estudiante ya cerró/)).toBeTruthy();
  await press(/^Cierre solo para este estudiante/);
  await press('Usar esta fecha');
  await press('Conceder');
  expect(grant).toHaveBeenCalledWith('tok', 1, 40, 3, { newClosesAt: expect.stringMatching(/Z$/), reason: 'Reposo' });
});

it('does not say that it is done when it was closed meanwhile: it asks for a date', async () => {
  await show([UNIT_2]);
  await write('Tiempo extra (minutos)', '10');
  await write('Motivo', 'Reposo');
  const closed = { ...OPEN, status: 'closed', phase: 'closed', closesAt: '2026-01-18T03:59:00' } as const;
  load.mockResolvedValue(grades(closed, [{ ...CARLA, extraTimeSec: 600 }]));
  await press('Conceder');
  expect(screen.getByText(MINUTES_NOT_ENOUGH)).toBeTruthy();
  expect(screen.getByText(/^Cerró el/)).toBeTruthy();
  expect(screen.queryByText(/^Listo/)).toBeNull();
  expect(screen.getByLabelText('Motivo').props.value).toBe('Reposo');
  await press(/^Cierre solo para este estudiante/);
  await press('Usar esta fecha');
  await press('Conceder');
  expect(grant).toHaveBeenLastCalledWith('tok', 1, 40, 3, { newClosesAt: expect.stringMatching(/Z$/), reason: 'Reposo' });
  expect(screen.getByText(/^Listo/)).toBeTruthy();
});

it('says when it could not check whether it is still open', async () => {
  await show([UNIT_2]);
  await write('Tiempo extra (minutos)', '10');
  await write('Motivo', 'Reposo');
  load.mockRejectedValue(offline());
  await press('Conceder');
  expect(screen.getByText(NOT_CHECKED)).toBeTruthy();
  expect(screen.getByText('Ya tiene +10 min. Lo que dejes vacío queda igual.')).toBeTruthy();
});

it('without connection it says why and keeps what was written, also on another assessment', async () => {
  grant.mockRejectedValueOnce(offline());
  await show([UNIT_2, UNIT_3, summary({ assessmentId: 42, title: 'Borrador' }), summary({ ...OPEN, assessmentId: 43, sectionId: 2, title: 'De otra sección' })]);
  await write('Tiempo extra (minutos)', '10');
  await write('Motivo', 'Reposo');
  await press('Conceder');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  await press('Elegir otra evaluación');
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  load.mockRejectedValueOnce(offline());
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: /^Unidad 3/ })));
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  await press('Reintentar');
  expect(screen.getByLabelText('Motivo').props.value).toBe('Reposo');
  await press('Conceder');
  expect(grant).toHaveBeenLastCalledWith('tok', 1, 41, 3, { extraTimeSec: 600, reason: 'Reposo' });
});

it('puts what the server refused next to its field', async () => {
  grant.mockRejectedValue(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { extraTimeSec: 'Es demasiado.' }));
  await show([UNIT_2]);
  await write('Tiempo extra (minutos)', '10');
  await write('Motivo', 'Reposo');
  await press('Conceder');
  expect(screen.getByText('Es demasiado.')).toBeTruthy();
  expect(screen.queryByText('Revisa los datos marcados.')).toBeNull();
});

it('explains when there is nothing to grant', async () => {
  await show([summary()]);
  expect(screen.getByText('No hay evaluaciones publicadas')).toBeTruthy();
  await screen.unmount();
  load.mockResolvedValue(grades({ ...OPEN, totalTimeMin: null }, [CARLA]));
  await show([UNIT_2]);
  expect(screen.getByText(/^Esta evaluación no tiene límite de tiempo/)).toBeTruthy();
  expect(screen.queryByLabelText('Tiempo extra (minutos)')).toBeNull();
  await screen.unmount();
  load.mockResolvedValue(grades(OPEN, []));
  await show([UNIT_2]);
  expect(screen.getByText('Este estudiante ya no está en la sección.')).toBeTruthy();
});
