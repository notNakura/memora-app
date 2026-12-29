// Notas de la evaluación (32) with a fake server.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import type { Grades } from '../../../services/api/teacherAssessments';
import { assessment } from '../../teacher-assessments/__fixtures__/assessments';
import { attempt, grades, student, unfinished } from '../__fixtures__/grades';

jest.setTimeout(20_000);

/** What going to another screen and returning does. */
let mockComeBack: (() => void)[];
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
  useLocalSearchParams: () => ({ assessmentId: '40' }),
  useFocusEffect: (effect: () => void | (() => void)) =>
    jest.requireActual('react').useEffect(() => {
      const leave = effect();
      mockComeBack.push(() => {
        leave?.();
        effect();
      });
      return leave;
    }, [effect]),
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: () => undefined,
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('../../../services/sync', () => ({ requestSync: async () => undefined }));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));
jest.mock('../saveCsv', () => ({ ...jest.requireActual('../saveCsv'), saveCsv: jest.fn(), shareCsv: jest.fn() }));

import { teacherAssessmentsApi as api } from '../../../services/api/teacherAssessments';
import { OFFLINE } from '../../teacher-assessments/client';
import { GradesRoute } from '../routes';
import { saveCsv, shareCsv } from '../saveCsv';
import { STILL_TIME, UNSENT } from '../UnfinishedSheet';
import { EXPORTED, NOT_SAVED, NOT_SHARED } from '../useGrades';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(button(name)));
const pressTwice = (name: string) => {
  const target = button(name);
  return settle(() => {
    fireEvent.press(target);
    fireEvent.press(target);
  });
};
const offline = () => new ApiError(0, 'NETWORK', 'sin red');
const save = saveCsv as jest.Mock;
const share = shareCsv as jest.Mock;

let load: jest.SpyInstance;
const show = async (loaded?: Grades) => {
  load = jest.spyOn(api, 'grades');
  if (loaded) load.mockResolvedValue(loaded);
  else load.mockRejectedValue(offline());
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GradesRoute />
    </SafeAreaProvider>,
  );
  await settle();
};
beforeEach(() => {
  mockComeBack = [];
  jest.restoreAllMocks();
  jest.clearAllMocks();
  save.mockReset().mockResolvedValue(true);
  share.mockReset().mockResolvedValue(undefined);
});

it('sums up the assessment and shows each student with the marks of the design', async () => {
  await show(grades());
  for (const label of ['Presentaron 4 de 5', /^Alcanzaron 80.%: 2$/, 'Promedio: 14,17 sobre 20']) expect(screen.getByLabelText(label)).toBeTruthy();
  for (const label of [
    'Andrea Díaz: nota 19 sobre 20, 95 % de aciertos, intento 1',
    'Luis Pérez: nota 10 sobre 20, 50 % de aciertos, intento 1. Plan de refuerzo',
    'Carla Rojas: nota 10,67 sobre 20, 53,33 % de aciertos, intento 1. +10 min concedidos',
    'José Silva: nota 17 sobre 20, 85 % de aciertos, intento 2. Sincronizado tras el cierre · válido. Intento 1: nota 12/20',
    'Andrés Medina: aún no la presenta',
  ]) {
    expect(screen.getByLabelText(label)).toBeTruthy();
  }
});

it('counts the same when closing it, with those who left the section, and marks every attempt that arrived late', async () => {
  const late = { isLateSync: true };
  const loaded = grades({ studentCount: 7, submittedCount: 5 }, [
    student(4, 'José Silva', [attempt(1, 60, 12, late), attempt(2, 85, 17, late)]),
    student(6, 'Ximena Zapata', [attempt(1, 50, 10, late), attempt(2, 40, 8)], { isEnrolled: false, countingAttempt: 1 }),
  ]);
  await show({ ...loaded, summary: { ...loaded.summary, studentCount: 8, submittedCount: 6 } });
  expect(screen.getByLabelText('Presentaron 6 de 8')).toBeTruthy();
  expect(screen.getByLabelText(/Sincronizado tras el cierre · válido\. Intento 1: nota 12\/20 · sincronizado tras el cierre$/)).toBeTruthy();
  expect(screen.getByLabelText(/Sincronizado tras el cierre · válido\. Intento 2: nota 8\/20\. Ya no está/)).toBeTruthy();
  await press('Cerrar ahora');
  expect(screen.getByText(/6 de 8 estudiantes ya la presentaron/)).toBeTruthy();
  // Only the buttons that close the assessment say so.
  expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
});

it('opens the student with this assessment, but not who left the section', async () => {
  await show(grades({}, [student(3, 'Carla Rojas'), student(6, 'Ximena Zapata', [], { isEnrolled: false })]));
  await press(/^Carla Rojas/);
  expect(mockRouter.push.mock.calls).toEqual([['/section/1/student/3?assessment=40']]);
  expect(screen.queryByRole('button', { name: /^Ximena Zapata/ })).toBeNull();
});

it('saves the file in a folder, once', async () => {
  const csv = jest.spyOn(api, 'gradesCsv').mockResolvedValue('Cédula;Nombre\r\n');
  await show(grades());
  await press('Exportar notas (CSV)');
  expect(csv).not.toHaveBeenCalled();
  await pressTwice('Guardar en una carpeta');
  expect(csv.mock.calls).toEqual([['tok', 1, 40]]);
  expect(save.mock.calls).toEqual([[expect.stringMatching(/^notas-evaluacion-40-\d{8}-\d{6}\.csv$/), 'Cédula;Nombre\r\n']]);
  expect(screen.getByText(EXPORTED)).toBeTruthy();
  expect(share).not.toHaveBeenCalled();
});

it('shares the file once, and says why when it could not', async () => {
  const csv = jest.spyOn(api, 'gradesCsv').mockRejectedValueOnce(offline()).mockResolvedValue('Cédula;Nombre\r\n');
  await show(grades());
  await press('Exportar notas (CSV)');
  await press('Compartir');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  share.mockRejectedValueOnce(new Error('no app'));
  await press('Compartir');
  expect(screen.getByText(NOT_SHARED)).toBeTruthy();
  await pressTwice('Compartir');
  expect(csv).toHaveBeenCalledTimes(3);
  expect(share).toHaveBeenCalledTimes(2);
  expect(share).toHaveBeenLastCalledWith(expect.stringMatching(/^notas-evaluacion-40-\d{8}-\d{6}\.csv$/), 'Cédula;Nombre\r\n');
  expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull();
  // It does not say that it was sent: the phone does not tell.
  expect(screen.queryByText(EXPORTED)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it('says why it was not exported, and nothing when the person chose no folder', async () => {
  const csv = jest.spyOn(api, 'gradesCsv').mockRejectedValueOnce(offline());
  await show(grades());
  await press('Exportar notas (CSV)');
  await press('Guardar en una carpeta');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  csv.mockResolvedValue('x');
  save.mockRejectedValueOnce(new Error('full'));
  await press('Guardar en una carpeta');
  expect(screen.getByText(NOT_SAVED)).toBeTruthy();
  save.mockResolvedValueOnce(false);
  await press('Guardar en una carpeta');
  expect(screen.queryByText(NOT_SAVED)).toBeNull();
  expect(screen.queryByText(EXPORTED)).toBeNull();
});

it('does not ask for a folder, nor who to send it to, once the person left the screen', async () => {
  let answer: (csv: string) => void = () => undefined;
  jest.spyOn(api, 'gradesCsv').mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await show(grades());
  await press('Exportar notas (CSV)');
  await press('Guardar en una carpeta');
  await screen.unmount();
  await settle(() => answer('x'));
  await show(grades());
  await press('Exportar notas (CSV)');
  await press('Compartir');
  await screen.unmount();
  await settle(() => answer('x'));
  expect(save).not.toHaveBeenCalled();
  expect(share).not.toHaveBeenCalled();
});

it('without connection it explains it, and keeps what was shown when it cannot be updated', async () => {
  await show();
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  load.mockResolvedValue(grades());
  await press('Reintentar');
  load.mockRejectedValue(offline());
  await settle(() => mockComeBack.forEach((visit) => visit()));
  expect(screen.getByText(/^No pudimos actualizar las notas/)).toBeTruthy();
  await press('Actualizar');
  expect(screen.getByLabelText(/^Andrea Díaz/)).toBeTruthy();
  load.mockResolvedValue(grades({ title: 'Otro título' }));
  await press('Actualizar');
  expect(screen.getByText('Otro título')).toBeTruthy();
  expect(screen.queryByText(/^No pudimos actualizar/)).toBeNull();
});

it('closes it once after asking, and goes to edit it', async () => {
  const closed = { status: 'closed', phase: 'closed' } as const;
  const close = jest.spyOn(api, 'close').mockRejectedValueOnce(offline());
  await show(grades());
  await press('Editar');
  expect(mockRouter.push.mock.calls).toEqual([['/teacher-assessment/40/edit']]);
  await press('Cerrar ahora');
  expect(close).not.toHaveBeenCalled();
  const confirm = () => screen.getAllByRole('button', { name: 'Cerrar ahora' }).at(-1)!;
  await settle(() => fireEvent.press(confirm()));
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  close.mockResolvedValue({ assessment: assessment(closed) });
  load.mockRejectedValue(offline());
  const target = confirm();
  await settle(() => {
    fireEvent.press(target);
    fireEvent.press(target);
  });
  expect(close).toHaveBeenCalledTimes(2);
  // Although the grades could not be loaded again, it no longer offers to close it.
  expect(screen.getByText(/^Cerraste la evaluación/)).toBeTruthy();
  expect(button('Reabrir')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
});

it('reopens it with a new date; a lost answer is not an error', async () => {
  const reopen = jest.spyOn(api, 'reopen').mockRejectedValueOnce(offline());
  await show(grades({ status: 'closed', phase: 'closed' }));
  await press('Reabrir');
  await press('Nuevo cierre: Elegir');
  await press('Usar esta fecha');
  const confirm = () => screen.getAllByRole('button', { name: 'Reabrir' }).at(-1)!;
  await settle(() => fireEvent.press(confirm()));
  const closesAt = reopen.mock.calls[0][3];
  reopen.mockRejectedValueOnce(new ApiError(409, 'ASSESSMENT_NOT_CLOSED', 'Solo se reabre una evaluación cerrada.'));
  load.mockResolvedValue(grades({ closesAt: closesAt.slice(0, -1) }));
  await settle(() => fireEvent.press(confirm()));
  expect(screen.getByText('Reabriste la evaluación.')).toBeTruthy();
  expect(button('Cerrar ahora')).toBeTruthy();
});

it('of an archived section it only shows and exports them; without students there is nothing to export', async () => {
  await show(grades({ isSectionArchived: true }, [student(1, 'Ana', [], { isEnrolled: false })]));
  expect(screen.getByText(/^La sección está archivada/)).toBeTruthy();
  expect(screen.getByLabelText('Ana: aún no la presenta. Ya no está en la sección')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Cerrar|Reabrir|Editar/ })).toBeNull();
  expect(button('Exportar notas (CSV)')).toBeEnabled();
  await screen.unmount();
  await show(grades({}, []));
  expect(button('Exportar notas (CSV)')).toBeDisabled();
});

describe('attempts nobody ended', () => {
  const loaded = (over: Parameters<typeof grades>[0] = {}) =>
    grades(over, [
      student(1, 'Andrea Díaz', [attempt(1, 95, 19)]),
      student(2, 'Luis Pérez', [], { unfinishedAttempt: unfinished() }),
      student(3, 'Carla Rojas', [attempt(1, 50, 10)], { unfinishedAttempt: unfinished({ attemptId: 'bbbb', attemptNumber: 2, timeEndsAt: null, isTimeUp: false }) }),
    ]);
  const ask = async (name = 'Luis Pérez') => {
    await press(/^Intentos sin terminar/);
    await press(`Anular el intento de ${name}`);
  };

  it('tells since when each one is in progress and whether its time ran out', async () => {
    await show(loaded());
    expect(screen.getByLabelText(/^Luis Pérez: aún no la presenta\. Intento 1 sin terminar · empezó el 15 ene 2099, .* · se le acabó el tiempo el 15 ene 2099, /)).toBeTruthy();
    expect(screen.getByLabelText(/^Carla Rojas: .*nota 10 sobre 20, .*\. Intento 2 sin terminar · empezó el .* · sin límite de tiempo$/)).toBeTruthy();
    await press('Intentos sin terminar (2)');
    expect(screen.getAllByRole('button', { name: /^Anular el intento de/ })).toHaveLength(2);
  });

  it('voids one, once, after telling what may be lost', async () => {
    const remove = jest.spyOn(api, 'voidAttempt').mockResolvedValue(undefined);
    await show(loaded());
    await ask('Carla Rojas');
    expect(screen.getByText(UNSENT)).toBeTruthy();
    expect(screen.getByText(STILL_TIME)).toBeTruthy();
    expect(remove).not.toHaveBeenCalled();
    // Although they could not be loaded again, it is no longer offered.
    load.mockRejectedValue(offline());
    await pressTwice('Anular intento');
    expect(remove.mock.calls).toEqual([['tok', 1, 40, 'bbbb']]);
    expect(screen.getByText('Anulaste el intento de Carla Rojas. Ya puede empezar otro.')).toBeTruthy();
    expect(button('Intentos sin terminar (1)')).toBeTruthy();
    expect(screen.queryByText(UNSENT)).toBeNull();
  });

  it('when it is closed for the student, says that another date is needed', async () => {
    jest.spyOn(api, 'voidAttempt').mockResolvedValue(undefined);
    await show(loaded({ phase: 'closed', status: 'closed' }));
    await ask();
    expect(screen.queryByText(STILL_TIME)).toBeNull();
    expect(screen.getByText(/^La evaluación ya cerró para este estudiante/)).toBeTruthy();
    await press('Anular intento');
    expect(screen.getByText('Anulaste el intento de Luis Pérez. Para que la presente otra vez, dale otra fecha de cierre.')).toBeTruthy();
  });

  it.each([
    [409, 'ATTEMPT_FINISHED', 'Luis Pérez ya había terminado ese intento: no se anuló.'],
    [404, 'ATTEMPT_NOT_FOUND', 'El intento de Luis Pérez ya estaba anulado.'],
  ])('when the server answers %i %s, it says so and loads the grades of now', async (status, code, told) => {
    jest.spyOn(api, 'voidAttempt').mockRejectedValue(new ApiError(status, code, 'Actualiza las notas.'));
    await show(loaded());
    await ask();
    load.mockResolvedValue(grades({}, [student(2, 'Luis Pérez', [attempt(1, 80, 16)])]));
    await press('Anular intento');
    expect(screen.getByText(told)).toBeTruthy();
    expect(screen.getByLabelText(/^Luis Pérez: .*nota 16 sobre 20/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Intentos sin terminar/ })).toBeNull();
  });

  it('without connection, or without permission, it stays as it was and can be tried again', async () => {
    const remove = jest.spyOn(api, 'voidAttempt').mockRejectedValueOnce(offline());
    await show(loaded());
    await ask();
    await press('Anular intento');
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    remove.mockRejectedValueOnce(new ApiError(404, 'ASSESSMENT_NOT_FOUND', 'No encontramos esa evaluación.'));
    await press('Anular intento');
    expect(screen.getByText('No encontramos esa evaluación.')).toBeTruthy();
    await press('Dejarlo como está');
    expect(button('Intentos sin terminar (2)')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('those of an archived section can no longer be voided', async () => {
    await show(loaded({ isSectionArchived: true }));
    expect(screen.getByLabelText(/^Luis Pérez: .*sin terminar/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Intentos sin terminar/ })).toBeNull();
  });
});
