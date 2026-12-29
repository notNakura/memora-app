// Presentar evaluación (13) over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, BackHandler } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { runExclusive } from '../../../services/sync/database';
import { syncNow } from '../../../services/sync';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { addAssessment, seedSection } from '../__fixtures__/assessments';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
let mockAttemptId = '';
let mockAssessmentId = '';
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
jest.mock('expo-secure-store', () => ({}));
const mockHaptics = { result: jest.fn() };
jest.mock('expo-haptics', () => ({
  selectionAsync: async () => undefined,
  notificationAsync: async () => mockHaptics.result(),
  impactAsync: async () => mockHaptics.result(),
}));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ attemptId: mockAttemptId, assessmentId: mockAssessmentId }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
const STUDENT = { institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null };
let mockUser = { id: 3, memberships: [STUDENT] };
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1 }) }));

import { inProgress } from '../../shell/inProgress';
import { hourText } from '../assessmentTexts';
import { AssessRoute, AttemptRoute, StartRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let node: Awaited<ReturnType<typeof openNodeDb>>;
let appState: (state: string) => void;
const runSync = jest.fn(async () => undefined);
let unregister: () => void;

beforeEach(async () => {
  jest.clearAllMocks();
  mockUser = { id: 3, memberships: [STUDENT] };
  jest.useFakeTimers({ now: new Date('2026-12-20T15:00:00.000Z'), doNotFake: ['nextTick', 'queueMicrotask'] });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appState = listener as never;
    return { remove: () => undefined } as never;
  });
  unregister = registerSyncRunner(runSync);
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 400; i++) await Promise.resolve();
  });
const wait = async (ms: number) => {
  await act(async () => jest.advanceTimersByTime(ms));
  await settle();
};
const show = async (route: React.ReactNode) => {
  await render(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};
const button = (name: string) => screen.getByRole('button', { name });
/** `times` taps in a row, before the first one is saved. */
const press = async (name: string, times = 1) => {
  const node = button(name);
  await act(async () => {
    for (let i = 0; i < times; i++) await fireEvent.press(node);
  });
  await settle();
};
const choose = async (text: string) => {
  await fireEvent.press(screen.getByRole('radio', { name: text }));
};
/** From Evaluar to its rules, as the person does. */
async function openRules(fields: Parameters<typeof addAssessment>[2]) {
  addAssessment(node.raw, 1, { title: 'Unidad 2', ...fields });
  await show(<AssessRoute />);
  await press('Empezar Unidad 2', 2);
  expect(mockRouter.push.mock.calls).toEqual([['/assessment/1']]);
  mockAssessmentId = '1';
  await screen.unmount();
  await show(<StartRoute />);
}
/** "Empezar ahora"; the time that the taps of the previous screen are ignored has gone by. */
async function startNow() {
  jest.setSystemTime(Date.now() + 1000);
  await press('Empezar ahora', 2);
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  mockAttemptId = mockRouter.replace.mock.calls[0][0].replace('/attempt/', '');
  await screen.unmount();
  await show(<AttemptRoute />);
}
async function begin(fields: Parameters<typeof addAssessment>[2]) {
  await openRules(fields);
  await startNow();
}
const attempts = () => node.all<{ paused_at: string | null; extra_time_sec: number }>('SELECT paused_at, extra_time_sec FROM attempt');
const answers = () => node.all('SELECT question_id AS q, selected_option_id AS o FROM answer ORDER BY question_id');

it('goes from the first question to the end without telling the result, and a double tap answers only one', async () => {
  await begin({ totalMin: 15 });
  expect(runSync).toHaveBeenCalled();
  runSync.mockClear();
  expect(screen.getByText('Pregunta 1 de 3')).toBeTruthy();
  expect(screen.getByLabelText('Tiempo restante: 15:00')).toBeTruthy();
  expect(screen.getAllByRole('radio')).toHaveLength(4);
  expect(button('Siguiente')).toBeDisabled();
  await wait(28_000);
  expect(screen.getByLabelText('Tiempo restante: 14:32')).toBeTruthy();

  await choose('Opción 10-2');
  await press('Siguiente', 2);
  expect(screen.getByText('Pregunta 2 de 3')).toBeTruthy();
  expect(button('Siguiente')).toBeDisabled();
  await press('Siguiente');
  expect(answers()).toEqual([{ q: 101, o: 102 }]);

  await choose('Opción 11-1');
  await press('Siguiente');
  await choose('Opción 12-1');
  expect(screen.queryByText(/correct|acert|fall|resultado/i)).toBeNull();
  await press('Terminar', 2);
  expect(screen.getByRole('header', { name: 'Resultados' })).toBeTruthy();
  expect(mockHaptics.result).not.toHaveBeenCalled();
  // Once per answer, the last one with the end.
  expect(runSync).toHaveBeenCalledTimes(3);
  await press('Volver');
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  await show(<AssessRoute />);
  expect(screen.getByRole('header', { name: 'Historial' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^(Empezar|Continuar) Unidad 2/ })).toBeNull();
});

it('says it is in progress until it ends, also in a pause, so nothing takes the person out without asking', async () => {
  await begin({ totalMin: 15 });
  expect(inProgress()).toMatchObject({ title: 'Tienes una evaluación en curso', text: expect.stringMatching(/^Queda en pausa/) });
  // While it asks, the clock is stopped.
  await act(async () => inProgress()?.onAsk?.());
  await settle();
  expect(screen.getByRole('header', { name: 'En pausa' })).toBeTruthy();
  expect(inProgress()).not.toBeNull();
  await press('Continuar');
  for (const [option, next] of [['Opción 10-2', 'Siguiente'], ['Opción 11-1', 'Siguiente'], ['Opción 12-1', 'Terminar']]) {
    expect(inProgress()).not.toBeNull();
    await choose(option);
    await press(next);
  }
  expect(screen.getByRole('header', { name: 'Resultados' })).toBeTruthy();
  expect(inProgress()).toBeNull();
});

it('leaving it, it is no longer in progress', async () => {
  await begin({ totalMin: null });
  expect(inProgress()).not.toBeNull();
  await screen.unmount();
  expect(inProgress()).toBeNull();
});

it('moves on when the time of a question runs out, also in the background, and ends with the total', async () => {
  await begin({ totalMin: 1, questionSec: 25 });
  expect(screen.getByText('0:25 para esta pregunta')).toBeTruthy();
  await choose('Opción 10-1');
  await wait(25_000);
  expect(screen.getByText('Pregunta 2 de 3')).toBeTruthy();
  // The option was marked and not sent: it is the answer.
  expect(screen.getByText('Se acabó el tiempo de la pregunta anterior: contó la opción que tenías marcada.')).toBeTruthy();
  expect(answers()).toEqual([{ q: 101, o: 101 }]);

  jest.setSystemTime(new Date('2026-12-20T15:00:56.000Z'));
  await act(async () => appState('active'));
  await settle();
  expect(screen.getByText('Pregunta 3 de 3')).toBeTruthy();
  expect(screen.getByLabelText('Tiempo restante: 0:05')).toBeTruthy();
  await wait(5000);
  expect(screen.getByText(/^Se acabó el tiempo\. Las preguntas sin responder/)).toBeTruthy();
  expect(node.all('SELECT finished_at FROM attempt')).toEqual([{ finished_at: '2026-12-20T15:01:01.000Z' }]);
});

it('the option marked is there after a pause, and the second tap of a double tap does not send it', async () => {
  await begin({ totalMin: 15 });
  await choose('Opción 10-2');
  await press('Pausar');
  await press('Continuar');
  expect(screen.getByRole('radio', { name: 'Opción 10-2' })).toBeChecked();
  await press('Siguiente');
  expect(answers()).toEqual([]);
  await wait(600);
  await press('Siguiente');
  expect(answers()).toEqual([{ q: 101, o: 102 }]);
});

it('the option marked counts when the application is killed and the total runs out, and the results say it', async () => {
  await begin({ totalMin: 1 });
  await choose('Opción 10-1');
  await settle();
  // Killed, not left: nothing of this screen runs again.
  const later = Date.now() + 3_600_000;
  await screen.unmount();
  await settle();
  node.raw.exec('UPDATE attempt SET paused_at = NULL');
  jest.setSystemTime(later);
  await show(<AttemptRoute />);
  expect(answers()).toEqual([{ q: 101, o: 101 }]);
  expect(screen.getByText('Se acabó el tiempo. Contó la opción que tenías marcada. Las preguntas sin responder cuentan como falladas.')).toBeTruthy();
});

it('shows what was failed with its right answer once the server sends it', async () => {
  await begin({ totalMin: 15 });
  for (const [option, next] of [['Opción 10-1', 'Siguiente'], ['Opción 11-2', 'Siguiente'], ['Opción 12-1', 'Terminar']]) {
    await choose(option);
    await press(next);
  }
  expect(screen.getByText('Verás cuáles fallaste cuando ya no te quede otro intento.')).toBeTruthy();
  expect(screen.queryByText(/Respuesta correcta/)).toBeNull();
  node.raw.exec(`UPDATE assessment SET allows_retake = 0; UPDATE attempt SET mastery_pct = 66.67;
    INSERT INTO failed_question (attempt_id, question_id, selected_option_id) VALUES ('${mockAttemptId}', 102, 112)`);
  await act(async () => appState('active'));
  await settle();
  expect(screen.getByRole('header', { name: 'Qué fallaste' })).toBeTruthy();
  expect(screen.getByLabelText('Pregunta 2. Pregunta 11. Tu respuesta: Opción 11-2. Respuesta correcta: Opción 11-1')).toBeTruthy();
  expect(screen.queryByText(/Verás cuáles/)).toBeNull();
});

it('leaving a question stops the clock and says so, and one touch in Evaluar goes on with it', async () => {
  await begin({ totalMin: 10 });
  await wait(10_000);
  await press('Salir de la evaluación');
  expect(screen.getByRole('header', { name: 'En pausa' })).toBeTruthy();
  expect(screen.getByText(/^El reloj está detenido .* Si sales, sigue en pausa: podrás continuar desde Hoy o Evaluar, en este teléfono\.$/)).toBeTruthy();
  expect(screen.queryAllByRole('radio')).toEqual([]);
  expect(mockRouter.back).not.toHaveBeenCalled();
  await press('Salir y seguir después');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  await screen.unmount();
  await wait(3_600_000);
  await show(<AssessRoute />);
  expect(screen.getByText(/^En pausa · /)).toBeTruthy();
  expect(screen.getByText('El tiempo está detenido.')).toBeTruthy();
  mockRouter.push.mockClear();
  await press('Continuar Unidad 2', 2);
  expect(mockRouter.push.mock.calls).toEqual([[`/attempt/${mockAttemptId}`]]);
  await screen.unmount();
  await show(<AttemptRoute />);
  expect(screen.getByLabelText('Tiempo restante: 9:50')).toBeTruthy();
  expect(node.all('SELECT extra_time_sec FROM attempt')).toEqual([{ extra_time_sec: 3600 }]);
});

it('the back button of the phone pauses first, and closing the screen any other way pauses too', async () => {
  const handlers = new Set<Parameters<typeof BackHandler.addEventListener>[1]>();
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_type, handler) => {
    handlers.add(handler);
    return { remove: () => void handlers.delete(handler) };
  });
  await begin({ totalMin: 10 });
  expect([...handlers].map((handler) => handler({} as Parameters<typeof handler>[0]))).toEqual([true]);
  await settle();
  expect(screen.getByRole('header', { name: 'En pausa' })).toBeTruthy();
  // Paused, the button leaves as in any other screen.
  expect(handlers.size).toBe(0);
  await press('Continuar');
  expect(attempts()[0].paused_at).toBeNull();
  await screen.unmount();
  await settle();
  expect(attempts()[0].paused_at).not.toBeNull();
});

it('with the application closed instead of leaving, the time goes on and Evaluar says it', async () => {
  await begin({ totalMin: 10 });
  await screen.unmount();
  await settle();
  // Nothing is saved when the system closes the application.
  node.raw.exec('UPDATE attempt SET paused_at = NULL');
  await wait(60_000);
  await show(<AssessRoute />);
  expect(screen.getByText('El tiempo sigue corriendo.')).toBeTruthy();
  await press('Continuar Unidad 2');
  await screen.unmount();
  await show(<AttemptRoute />);
  expect(screen.getByLabelText('Tiempo restante: 9:00')).toBeTruthy();
});

it('tells the real rules before the clock starts, and going back does not use the attempt', async () => {
  await openRules({ totalMin: 15, questionSec: 60 });
  // The second tap of a double tap on "Empezar".
  await press('Empezar ahora');
  expect(screen.getByText('Tienes 15 minutos en total y 1 minuto por pregunta')).toBeTruthy();
  expect(screen.getByText(/cuenta la opción que tengas marcada y pasas a la siguiente\. Sin ninguna, cuenta como fallada\. Si se acaba el total, la evaluación termina: cuenta la opción que tengas marcada/)).toBeTruthy();
  expect(screen.getByText('No se vuelve atrás')).toBeTruthy();
  expect(screen.getByText('Si sales, queda en pausa')).toBeTruthy();
  expect(screen.getByText('La meta es 80\u00a0% de aciertos. Si no llegas, podrás presentarla una vez más, al completar tu plan de refuerzo y antes del cierre.')).toBeTruthy();
  await wait(60_000);
  await press('Volver');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(attempts()).toEqual([]);
  await startNow();
  expect(screen.getByLabelText('Tiempo restante: 15:00')).toBeTruthy();
});

it('one that closes while its rules are read does not start', async () => {
  await openRules({ closesAt: '2026-12-20T15:05:00' });
  await wait(5 * 60_000);
  expect(screen.queryByRole('button', { name: 'Empezar ahora' })).toBeNull();
  expect(screen.getByLabelText(/^Ahora no puedes empezarla\. Unidad 2\. Sin presentar · cerró hoy/)).toBeTruthy();
  expect(attempts()).toEqual([]);
});

it('says that the time of the last question ran out, also to a screen reader', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await begin({ totalMin: null, questionSec: 30 });
  await choose('Opción 10-1');
  await press('Siguiente');
  await wait(30_000);
  expect(announce).toHaveBeenLastCalledWith('Se acabó el tiempo de la pregunta anterior sin ninguna opción marcada: cuenta como fallada. Pregunta 3 de 3. Pregunta 12');
  await wait(30_000);
  expect(screen.getByText('Se acabó el tiempo en 2 preguntas sin opción marcada: cuentan como falladas.')).toBeTruthy();
  expect(announce).toHaveBeenLastCalledWith('Se acabó el tiempo en 2 preguntas sin opción marcada: cuentan como falladas.');
});

it('keeps the question when saving fails', async () => {
  await begin({});
  node.raw.exec("CREATE TRIGGER full BEFORE INSERT ON answer BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
  await choose('Opción 10-1');
  await press('Siguiente');
  expect(screen.getByText('No pudimos guardar el cambio. Intenta de nuevo.')).toBeTruthy();
  node.raw.exec('DROP TRIGGER full');
  await press('Siguiente');
  expect(screen.getByText('Pregunta 2 de 3')).toBeTruthy();
});

it('an attempt in progress on another phone is shown, but cannot be continued nor changed here', async () => {
  addAssessment(node.raw, 1, { title: 'Unidad 2', totalMin: 10, questionSec: 60 });
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('other', 1, 3, '2026-12-20T14:00:00')");
  await show(<AssessRoute />);
  expect(screen.getByText(/^En curso · /)).toBeTruthy();
  expect(screen.getByText(/^La empezaste en otro teléfono: termínala allí\. .* pide a tu profesor que anule este intento/)).toBeTruthy();
  expect(screen.queryByText(/Ya cerró/)).toBeNull();
  // It may be paused there.
  expect(screen.queryByText('El tiempo sigue corriendo.')).toBeNull();
  expect(screen.queryByRole('button', { name: /Unidad 2/ })).toBeNull();
  await screen.unmount();

  mockAttemptId = 'other';
  await show(<AttemptRoute />);
  await wait(120_000);
  expect(screen.getByText(/^La empezaste en otro teléfono: termínala allí\./)).toBeTruthy();
  expect(screen.queryAllByRole('radio')).toEqual([]);
  expect(answers()).toEqual([]);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);

  // Its end arrives with a sync, already graded.
  node.raw.exec("UPDATE attempt SET finished_at = '2026-12-20T15:01:00', mastery_pct = 66.67, grade = 13.33");
  await act(async () => appState('active'));
  await settle();
  expect(screen.getByText('66,67\u00a0%')).toBeTruthy();
  expect(screen.getByLabelText('2 respuestas correctas: verás esas tarjetas menos seguido')).toBeTruthy();
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('shows the results of the phone at once and changes them for the ones of the server', async () => {
  await begin({});
  node.raw.exec('UPDATE assessment SET show_grade = 1');
  for (const option of ['Opción 10-1', 'Opción 11-1', 'Opción 12-2']) {
    await choose(option);
    await press(option.startsWith('Opción 12') ? 'Terminar' : 'Siguiente');
  }
  expect(screen.getByText('66,67\u00a0%')).toBeTruthy();
  expect(screen.getByText('Meta: 80\u00a0%')).toBeTruthy();
  expect(screen.getByText('Te faltan 13,33 puntos para la meta.')).toBeTruthy();
  expect(screen.getByLabelText('1 respuesta fallada: verás esa tarjeta más seguido')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Plan de refuerzo' })).toBeTruthy();
  expect(screen.getByText('Nota de la evaluación: 13,33 / 20')).toBeTruthy();
  expect(screen.getByText(/^Resultado calculado en el teléfono/)).toBeTruthy();

  node.raw.exec('UPDATE attempt SET mastery_pct = 100, grade = 20');
  await act(async () => appState('active'));
  await settle();
  expect(screen.getByRole('header', { name: '¡Meta alcanzada!' })).toBeTruthy();
  expect(screen.getByLabelText('3 respuestas correctas: verás esas tarjetas menos seguido')).toBeTruthy();
  expect(screen.queryByText(/^Resultado calculado/)).toBeNull();
  await screen.unmount();

  await show(<AssessRoute />);
  mockRouter.push.mockClear();
  await press('Unidad 2. Intento 1 · 100\u00a0% de dominio. Presentada hoy a las ' + hourText(new Date()) + ' · cierra en 3 días, el 23 dic a las ' + hourText(new Date('2026-12-23T22:00:00Z')) + '. Nota 20 de 20');
  expect(mockRouter.push).toHaveBeenCalledWith(`/attempt/${mockAttemptId}`);
});

it('an attempt whose time ran out in a suspended institution does not stop Evaluar from being read', async () => {
  addAssessment(node.raw, 1, { title: 'Unidad 2' });
  addAssessment(node.raw, 2, { section: 8, deck: 2, totalMin: 10 }, [20]);
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, started_here) VALUES ('stuck', 2, 3, '2026-12-20T14:00:00', 1);
    UPDATE institution SET status = 'suspended' WHERE institution_id = 2`);
  await show(<AssessRoute />);
  expect(button('Empezar Unidad 2')).toBeTruthy();
  await screen.unmount();
  mockAttemptId = 'stuck';
  await show(<AttemptRoute />);
  expect(screen.getByText(/^Esta institución está suspendida/)).toBeTruthy();
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('an answer given while the attempt is being read again is not lost', async () => {
  await begin({});
  await choose('Opción 10-2');
  let release = () => undefined as void;
  void runExclusive(mockDb, () => new Promise<void>((resolve) => (release = resolve)));
  await act(async () => appState('active'));
  await press('Siguiente', 2);
  release();
  await settle();
  expect(screen.getByText('Pregunta 2 de 3')).toBeTruthy();
  expect(answers()).toEqual([{ q: 101, o: 102 }]);
});

it('the one in progress on another phone, already closed, also needs another date', async () => {
  addAssessment(node.raw, 1, { title: 'Unidad 2', closesAt: '2026-12-20T14:30:00' });
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('other', 1, 3, '2026-12-20T14:00:00')");
  await show(<AssessRoute />);
  expect(screen.getByText('Ya cerró: pide también otra fecha de cierre.')).toBeTruthy();
});

it.each([
  ['a question on screen', 1],
  ['its results on screen', 3],
])('voided with %s, it cannot go on: it says so and goes back to Evaluar', async (_case, answered) => {
  await begin({});
  for (const card of [10, 11, 12].slice(0, answered)) {
    await choose(`Opción ${card}-1`);
    await press(card === 12 ? 'Terminar' : 'Siguiente');
  }
  const voided = [{ attempt_id: mockAttemptId, assessment_id: 1, attempt_number: 1 }];
  const api = { push: async () => ({ results: [], conflicts: 0 }), pull: async () => ({ cursor: 'c', tables: { voided_attempt: voided } }) };
  await act(async () => void (await syncNow({ db: mockDb, api, call: (fn) => fn('t'), userId: 3, device: 'Android' })));
  await settle();
  expect(screen.getByRole('header', { name: 'Se anuló este intento' })).toBeTruthy();
  expect(screen.queryAllByRole('radio')).toEqual([]);
  // What wakes the screen up later does not bring it back.
  await act(async () => appState('active'));
  await wait(3_600_000);
  expect(screen.getByRole('header', { name: 'Se anuló este intento' })).toBeTruthy();
  expect(node.all("SELECT * FROM pending_change WHERE table_name IN ('attempt', 'answer')")).toEqual([]);
  await press('Volver a Evaluar');
  expect(mockRouter.back).toHaveBeenCalled();
});

const LOST = [
  ['removed from their only institution', []],
  ['now a teacher there', [{ ...STUDENT, role: 'teacher' }]],
  ['removed there and still a student in another one', [{ ...STUDENT, institutionId: 2 }]],
] as const;
const again = async (route: React.ReactNode) => {
  await screen.rerender(<SafeAreaProvider initialMetrics={metrics}>{route}</SafeAreaProvider>);
  await settle();
};

it.each(LOST)('someone %s goes on with the open assessment, finishes it and leaves', async (_case, memberships) => {
  await begin({ totalMin: 15 });
  await choose('Opción 10-2');
  mockUser = { id: 3, memberships: [...memberships] };
  await again(<AttemptRoute />);
  // The same screen, with the option they had chosen.
  await press('Siguiente');
  expect(answers()).toEqual([{ q: 101, o: 102 }]);
  expect(button('Salir de la evaluación')).toBeTruthy();
  await choose('Opción 11-1');
  await press('Siguiente');
  await choose('Opción 12-1');
  await press('Terminar');
  expect(screen.getByRole('header', { name: 'Resultados' })).toBeTruthy();
  await press('Volver');
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

it('who is not a student does not open an assessment', async () => {
  await begin({});
  await screen.unmount();
  mockUser = { id: 3, memberships: [{ ...STUDENT, role: 'teacher' }] };
  await show(<AttemptRoute />);
  expect(screen.queryByRole('button')).toBeNull();
});
