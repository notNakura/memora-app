// Revisar preguntas (31) with a fake server: each change answers with the whole assessment.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import type { Assessment } from '../../../services/api/teacherAssessments';
import { assessment, question } from '../__fixtures__/assessments';

jest.setTimeout(20_000);

let mockParams: Record<string, string>;
let mockUnsaved: boolean;
/** What going to another screen and returning does. */
let mockComeBack: (() => void)[];
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), dismissTo: jest.fn() };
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
  usePreventRemove: (prevent: boolean) => {
    mockUnsaved = prevent;
  },
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
const mockRequestSync = jest.fn(async () => undefined);
/** What waits for a sync to finish. */
const mockSynced = new Set<(outcome: { offline: boolean }) => void>();
jest.mock('../../../services/sync', () => ({
  requestSync: () => mockRequestSync(),
  onSyncFinished: (listener: (outcome: { offline: boolean }) => void) => {
    mockSynced.add(listener);
    return () => mockSynced.delete(listener);
  },
}));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

import { teacherAssessmentsApi as api } from '../../../services/api/teacherAssessments';
import { OFFLINE } from '../client';
import { publishText } from '../ReviewScreen';
import { NOT_SAVED } from '../QuestionRow';
import { ReviewRoute } from '../routes';
import { canEditQuestions, moveTo } from '../useReview';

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
const DATES = { opensAt: '2099-01-14T12:00:00', closesAt: '2099-01-18T03:59:00' };
const published = (over: Partial<Assessment> = {}) => assessment({ ...DATES, status: 'published', phase: 'scheduled', ...over });

let detail: jest.SpyInstance;
const show = async (loaded: Assessment, params: Record<string, string> = {}) => {
  mockParams = { assessmentId: '40', ...params };
  detail = jest.spyOn(api, 'detail').mockResolvedValue({ assessment: loaded });
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ReviewRoute />
    </SafeAreaProvider>,
  );
  await settle();
};
beforeEach(() => {
  mockComeBack = [];
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it('tells when it was created with fewer questions than asked', async () => {
  await show(assessment(), { created: '12', requested: '15' });
  expect(screen.getByText(/para 15 preguntas: quedó con 12/)).toBeTruthy();
});

it('rewrites a question seeing the original, and keeps the text when it cannot be saved', async () => {
  const rewrite = jest.spyOn(api, 'rewrite').mockRejectedValueOnce(offline());
  await show(assessment({ questions: [question(1, 'Uno'), question(2, 'Mi texto', { cardFront: 'Dos', isPromptEdited: true })] }));
  await press('Pregunta 2. Mi texto');
  expect(screen.getByText('Original de la tarjeta: Dos')).toBeTruthy();
  await settle(() => fireEvent.changeText(screen.getByLabelText('Enunciado de la pregunta 2'), ' Otro texto '));
  expect(mockUnsaved).toBe(true);
  await press('Guardar enunciado');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  expect(screen.getByLabelText('Enunciado de la pregunta 2').props.value).toBe(' Otro texto ');
  rewrite.mockResolvedValue({ assessment: assessment({ questions: [question(1, 'Uno'), question(2, 'Otro texto')] }) });
  await pressTwice('Guardar enunciado');
  expect(rewrite.mock.calls.slice(1)).toEqual([['tok', 1, 40, 2, 'Otro texto']]);
  expect(button('Pregunta 2. Otro texto')).toBeTruthy();
  expect(mockUnsaved).toBe(false);
});

it('keeps what is being written when «Actualizar» fails, and after it works', async () => {
  await show(assessment());
  await press('Pregunta 1. Uno');
  await settle(() => fireEvent.changeText(screen.getByLabelText('Enunciado de la pregunta 1'), 'A medias'));
  detail.mockRejectedValue(offline());
  await settle(() => mockComeBack.forEach((visit) => visit()));
  expect(screen.getByText(/^No pudimos actualizar la evaluación/)).toBeTruthy();
  await press('Actualizar');
  expect(detail).toHaveBeenCalledTimes(3);
  expect(screen.getByLabelText('Enunciado de la pregunta 1').props.value).toBe('A medias');
  expect(screen.getByText(/^No pudimos actualizar la evaluación/)).toBeTruthy();
  detail.mockResolvedValue({ assessment: assessment({ title: 'Otro título' }) });
  await press('Actualizar');
  expect(screen.getByText(/Otro título/)).toBeTruthy();
  expect(screen.queryByText(/^No pudimos actualizar/)).toBeNull();
  expect(screen.getByLabelText('Enunciado de la pregunta 1').props.value).toBe('A medias');
});

it('a slow «Actualizar» does not bring back the old wording, and saving takes its warning away', async () => {
  await show(assessment());
  await press('Pregunta 1. Uno');
  await settle(() => fireEvent.changeText(screen.getByLabelText('Enunciado de la pregunta 1'), 'Primera'));
  detail.mockRejectedValue(offline());
  await settle(() => mockComeBack.forEach((visit) => visit()));
  expect(screen.getByText(/^No pudimos actualizar la evaluación/)).toBeTruthy();
  let answer: (old: { assessment: Assessment }) => void = () => undefined;
  detail.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await press('Actualizar');
  jest.spyOn(api, 'rewrite').mockResolvedValue({ assessment: assessment({ questions: [question(1, 'Primera'), question(2, 'Dos')] }) });
  await press('Guardar enunciado');
  expect(screen.queryByText(/^No pudimos actualizar/)).toBeNull();
  await settle(() => answer({ assessment: assessment() }));
  expect(button('Pregunta 1. Primera')).toBeTruthy();
});

it('when it opens while a question is being written, tells why it is not saved and lets go of it', async () => {
  const rewrite = jest.spyOn(api, 'rewrite').mockRejectedValue(new ApiError(409, 'ASSESSMENT_OPENED', 'Esta evaluación ya abrió.'));
  const close = jest.spyOn(api, 'close').mockResolvedValue({ assessment: published({ status: 'closed', phase: 'closed' }) });
  await show(published());
  await press('Pregunta 1. Uno');
  await settle(() => fireEvent.changeText(screen.getByLabelText('Enunciado de la pregunta 1'), 'A medias'));
  detail.mockResolvedValue({ assessment: published({ phase: 'open' }) });
  await press('Guardar enunciado');
  expect(screen.getByText(NOT_SAVED)).toBeTruthy();
  expect(screen.getByText('A medias')).toBeTruthy();
  expect(screen.getByText('Se queda así: Uno')).toBeTruthy();
  // It does not stop closing the assessment, which would send it again.
  await press('Cerrar evaluación');
  expect(screen.getByRole('header', { name: '¿Cerrar la evaluación?' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
  await press('Dejarla como está');
  expect(rewrite).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  await press('Cerrar edición');
  expect(screen.queryByText('A medias')).toBeNull();
  expect(screen.getByLabelText('Pregunta 1. Uno')).toBeTruthy();
  expect(mockUnsaved).toBe(false);
});

it('changes the order without dragging: to a place, up or down, and saves it once', async () => {
  const reorder = jest.spyOn(api, 'reorder').mockResolvedValue({
    assessment: assessment({ questions: [question(2, 'Dos'), question(3, 'Tres'), question(1, 'Uno')] }),
  });
  await show(assessment());
  await settle(() => fireEvent(button('Pregunta 1. Uno'), 'longPress'));
  expect(button('Subir')).toBeDisabled();
  await press('Poner en el lugar 3, donde está: Tres');
  expect(screen.getByText('Moviendo: pregunta 3 de 3')).toBeTruthy();
  await press('Subir');
  await press('Bajar');
  expect(reorder).not.toHaveBeenCalled();
  await pressTwice('Guardar orden');
  expect(reorder.mock.calls).toEqual([['tok', 1, 40, [2, 3, 1]]]);
  expect(button('Pregunta 3. Uno')).toBeTruthy();
  expect(moveTo([1, 2, 3, 4], 4, 1)).toEqual([1, 4, 2, 3]);
});

it('leaves the order as it was when moving is cancelled', async () => {
  const reorder = jest.spyOn(api, 'reorder');
  await show(assessment());
  await settle(() => fireEvent(button('Pregunta 1. Uno'), 'longPress'));
  await press('Bajar');
  expect(mockUnsaved).toBe(true);
  await press('Cancelar');
  expect(button('Pregunta 1. Uno')).toBeTruthy();
  expect(mockUnsaved).toBe(false);
  expect(reorder).not.toHaveBeenCalled();
});

it('removes a question, asking only when its wording would be lost', async () => {
  const edited = question(2, 'Mi texto', { cardFront: 'Dos', isPromptEdited: true });
  const remove = jest.spyOn(api, 'removeQuestion').mockResolvedValueOnce({ assessment: assessment({ questions: [edited] }) });
  await show(assessment({ questions: [question(1, 'Uno'), edited] }));
  await press('Quitar la pregunta 1');
  expect(remove).toHaveBeenCalledWith('tok', 1, 40, 1);
  await press('Quitar la pregunta 1');
  expect(remove).toHaveBeenCalledTimes(1);
  // The answer was lost, but it had been removed.
  remove.mockRejectedValueOnce(new ApiError(404, 'QUESTION_NOT_FOUND', 'Esa pregunta ya no está en la evaluación.'));
  detail.mockResolvedValue({ assessment: assessment({ questions: [] }) });
  await press('Quitar pregunta');
  expect(screen.getByText(/^No tiene preguntas/)).toBeTruthy();
  expect(button('Publicar evaluación')).toBeDisabled();
});

it('adds the chosen cards of the deck', async () => {
  jest.spyOn(api, 'availableCards').mockResolvedValue({ cards: [{ cardId: 40, front: 'Cuatro', back: '4' }, { cardId: 50, front: 'Cinco', back: '5' }] });
  const add = jest.spyOn(api, 'addQuestions').mockResolvedValue({ assessment: assessment({ questions: [question(1, 'Uno'), question(5, 'Cinco')] }) });
  await show(assessment({ questions: [question(1, 'Uno')] }));
  await press('Agregar preguntas');
  await settle(() => fireEvent.press(screen.getByRole('checkbox', { name: 'Cinco. 5' })));
  await pressTwice('Agregar 1 pregunta');
  expect(add.mock.calls).toEqual([['tok', 1, 40, [50]]]);
  expect(screen.getByText('Agregaste una pregunta al final.')).toBeTruthy();
});

it('shows the questions that were added although the answer was lost', async () => {
  jest.spyOn(api, 'availableCards').mockResolvedValue({ cards: [{ cardId: 50, front: 'Cinco', back: '5' }] });
  const add = jest.spyOn(api, 'addQuestions').mockRejectedValue(offline());
  await show(assessment({ questions: [question(1, 'Uno')] }));
  await press('Agregar preguntas');
  await settle(() => fireEvent.press(screen.getByRole('checkbox', { name: 'Cinco. 5' })));
  await press('Agregar 1 pregunta');
  // It did not arrive: the sheet stays, with what was chosen.
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  detail.mockResolvedValue({ assessment: assessment({ questions: [question(1, 'Uno'), question(5, 'Cinco')] }) });
  await press('Agregar 1 pregunta');
  expect(add).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Agregaste una pregunta al final.')).toBeTruthy();
  expect(button('Pregunta 2. Cinco')).toBeTruthy();
});

describe('a question whose answer was lost, as well as the one that would have told', () => {
  const added = () => ({ assessment: assessment({ questions: [question(1, 'Uno'), question(5, 'Cinco')] }) });
  const lose = async () => {
    const cards = jest.spyOn(api, 'availableCards').mockResolvedValueOnce({ cards: [{ cardId: 50, front: 'Cinco', back: '5' }] });
    jest.spyOn(api, 'addQuestions').mockRejectedValue(offline());
    await show(assessment({ questions: [question(1, 'Uno')] }));
    cards.mockRejectedValue(offline());
    detail.mockRejectedValue(offline());
    await press('Agregar preguntas');
    await settle(() => fireEvent.press(screen.getByRole('checkbox', { name: 'Cinco. 5' })));
    await press('Agregar 1 pregunta');
    expect(screen.getAllByText(OFFLINE)[0]).toBeTruthy();
    return cards;
  };
  /** The screen behind has its own «Volver». */
  const leaveSheet = () => settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));

  it('shows up by itself when the connection is back', async () => {
    await lose();
    expect(mockRequestSync).toHaveBeenCalledTimes(1);
    const asked = detail.mock.calls.length;
    await settle(() => mockSynced.forEach((listener) => listener({ offline: true })));
    expect(detail).toHaveBeenCalledTimes(asked);
    detail.mockResolvedValue(added());
    await settle(() => mockSynced.forEach((listener) => listener({ offline: false })));
    await leaveSheet();
    expect(button('Pregunta 2. Cinco')).toBeTruthy();
    expect(screen.getByText('Agregaste una pregunta al final.')).toBeTruthy();
    expect(mockSynced.size).toBe(0);
  });

  it('shows up when the cards are loaded again', async () => {
    const cards = await lose();
    cards.mockResolvedValue({ cards: [] });
    detail.mockResolvedValue(added());
    await press('Reintentar');
    await leaveSheet();
    expect(button('Pregunta 2. Cinco')).toBeTruthy();
  });

  it('leaving the sheet without connection says that something may be missing', async () => {
    await lose();
    await leaveSheet();
    expect(screen.getByText(/^No pudimos actualizar la evaluación: puede que falten tus últimos cambios/)).toBeTruthy();
    detail.mockResolvedValue(added());
    await press('Actualizar');
    expect(button('Pregunta 2. Cinco')).toBeTruthy();
  });
});

it('publishes once after telling who gets it; a lost answer is not an error', async () => {
  const publish = jest.spyOn(api, 'publish').mockRejectedValueOnce(offline());
  await show(assessment(DATES));
  await press('Publicar evaluación');
  expect(publish).not.toHaveBeenCalled();
  expect(screen.getByText(/^La verán los 32 estudiantes de Sección 1 de SI III\. Abre el .* y cierra el /)).toBeTruthy();
  await press('Publicar');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  publish.mockRejectedValueOnce(new ApiError(409, 'ASSESSMENT_NOT_DRAFT', 'Esta evaluación ya se publicó.'));
  detail.mockResolvedValue({ assessment: published() });
  await pressTwice('Publicar');
  expect(publish).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/^Publicaste la evaluación/)).toBeTruthy();
  expect(button('Cerrar evaluación')).toBeTruthy();
});

it('does not publish without a closing date, and offers to set it', async () => {
  const publish = jest.spyOn(api, 'publish');
  await show(assessment());
  await press('Publicar evaluación');
  expect(screen.getByRole('header', { name: 'Falta la fecha de cierre' })).toBeTruthy();
  await press('Fijar la fecha');
  expect(publish).not.toHaveBeenCalled();
  expect(mockRouter.push).toHaveBeenCalledWith('/teacher-assessment/40/edit');
});

it('keeps the draft with what was being written', async () => {
  const rewrite = jest.spyOn(api, 'rewrite').mockResolvedValue({ assessment: assessment() });
  await show(assessment());
  await press('Pregunta 1. Uno');
  await settle(() => fireEvent.changeText(screen.getByLabelText('Enunciado de la pregunta 1'), 'Primera'));
  await press('Guardar borrador');
  expect(rewrite).toHaveBeenCalledWith('tok', 1, 40, 1, 'Primera');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/^\/teacher\/evaluations\?saved=draft/));
});

it('shows every option of each question, also the wrong ones, before publishing', async () => {
  const options = [
    { optionId: 1, text: 'Un tipo de dato', isCorrect: false },
    { optionId: 2, text: 'Un objeto del que se guarda información', isCorrect: true },
  ];
  await show(assessment({ questions: [question(1, 'Uno', { options })] }));
  expect(screen.getByLabelText('Opciones de la pregunta 1: Un tipo de dato; Un objeto del que se guarda información, la correcta')).toBeTruthy();
  expect(screen.getByText('Un tipo de dato')).toBeTruthy();
  expect(screen.getAllByText('Correcta')).toHaveLength(1);
  await press('Pregunta 1. Uno');
  expect(screen.getByText('Un tipo de dato')).toBeTruthy();
});

it('an open one only changes its settings and closes; a closed one is reopened with a new date', async () => {
  const close = jest.spyOn(api, 'close').mockResolvedValue({ assessment: published({ status: 'closed', phase: 'closed' }) });
  await show(published({ phase: 'open', submittedCount: 5 }));
  expect(screen.queryByRole('button', { name: /^(Pregunta|Quitar|Agregar)/ })).toBeNull();
  expect(button('Cambiar datos')).toBeTruthy();
  await press('Cerrar evaluación');
  expect(screen.getByText(/^Nadie más podrá empezarla\. 5 de 32/)).toBeTruthy();
  await pressTwice('Cerrar ahora');
  expect(close).toHaveBeenCalledTimes(1);
  await press('Reabrir evaluación');
  expect(button('Reabrir')).toBeDisabled();
});

it('reopens once with the new date, telling that it opens at once; a lost answer is not an error', async () => {
  const reopen = jest.spyOn(api, 'reopen').mockRejectedValueOnce(offline());
  await show(published({ status: 'closed', phase: 'closed' }));
  await press('Reabrir evaluación');
  expect(screen.getByText(/^Se abre de inmediato, aunque la hayas cerrado antes de su hora de apertura/)).toBeTruthy();
  await press('Nuevo cierre: Elegir');
  await press('Usar esta fecha');
  await press('Reabrir');
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  const closesAt = reopen.mock.calls[0][3];
  expect(Date.parse(closesAt)).toBeGreaterThan(Date.now());
  reopen.mockRejectedValueOnce(new ApiError(409, 'ASSESSMENT_NOT_CLOSED', 'Solo se reabre una evaluación cerrada. Actualiza la lista.'));
  detail.mockResolvedValue({ assessment: published({ phase: 'open', closesAt: closesAt.slice(0, -1) }) });
  await pressTwice('Reabrir');
  expect(reopen.mock.calls).toEqual([['tok', 1, 40, closesAt], ['tok', 1, 40, closesAt]]);
  expect(screen.getByText('Reabriste la evaluación.')).toBeTruthy();
  expect(button('Cerrar evaluación')).toBeTruthy();
});

it('knows until when the questions change and who sees it', () => {
  expect(canEditQuestions({ phase: 'scheduled', hasAttempts: false })).toBe(true);
  expect(canEditQuestions({ phase: 'scheduled', hasAttempts: true })).toBe(false);
  expect(canEditQuestions({ phase: 'open', hasAttempts: false })).toBe(false);
  const text = publishText(assessment({ ...DATES, opensAt: null, studentCount: 1 }));
  expect(text).toMatch(/^La verá el único estudiante de Sección 1 de SI III\. Abre apenas la publiques/);
  expect(publishText(assessment({ ...DATES, studentCount: 0 }))).toMatch(/aún no tiene estudiantes/);
});
