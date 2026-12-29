/**
 * @jest-environment node
 */
// Evaluaciones and Crear evaluación (30) with the real local schema; only the server and the router are fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { assessment, summary, TEACHER_DATA } from '../__fixtures__/assessments';

// Whole journeys: a busy computer takes longer than the 5 s of Jest.
jest.setTimeout(20_000);

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
let mockParams: Record<string, string> = {};
let mockUnsaved: boolean;
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
const mockSession = {
  user: { id: 2, memberships: [{ institutionId: 1, role: 'teacher', status: 'active' }] },
  activeInstitutionId: 1,
  withAccess: (call: (token: string) => unknown) => call('tok'),
};
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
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
jest.mock('../../../services/sync', () => ({ requestSync: async () => undefined, onSyncFinished: () => () => undefined }));
jest.mock('../../auth/session', () => ({ useSession: () => mockSession }));

import { teacherAssessmentsApi as api } from '../../../services/api/teacherAssessments';
import { LOCKED } from '../AssessmentFormScreen';
import { OFFLINE } from '../client';
import { ArchivedAssessmentsRoute, AssessmentsRoute, EditAssessmentRoute, NewAssessmentRoute } from '../routes';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(button(name)));
const write = (label: string | RegExp, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
const show = async (route: React.ReactElement, params: Record<string, string> = {}) => {
  mockParams = params;
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {route}
    </SafeAreaProvider>,
  );
  await settle();
};
const offline = () => new ApiError(0, 'NETWORK', 'sin red');

let list: jest.SpyInstance;
let create: jest.SpyInstance;
beforeEach(async () => {
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec(TEACHER_DATA);
  jest.restoreAllMocks();
  jest.clearAllMocks();
  list = jest.spyOn(api, 'list').mockResolvedValue({ assessments: [] });
  create = jest.spyOn(api, 'create').mockResolvedValue({ assessment: assessment() });
});

describe('Evaluaciones', () => {
  it('lists every assessment with its state; only a draft can be deleted', async () => {
    list.mockResolvedValue({
      assessments: [
        summary(),
        summary({ assessmentId: 41, title: 'Parcial', status: 'published', phase: 'open', submittedCount: 5 }),
        summary({ assessmentId: 42, title: 'Quiz', status: 'closed', phase: 'closed' }),
      ],
    });
    await show(<AssessmentsRoute />);
    for (const text of ['Borrador', 'Publicada · abierta', 'Cerrada', '5 de 32 estudiantes la presentaron']) expect(screen.getAllByText(text)[0]).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([
      'Nueva evaluación', 'Continuar Evaluación Modelo ER', 'Eliminar el borrador Evaluación Modelo ER', 
      'Notas de Parcial', 'Ver Parcial', 'Notas de Quiz', 'Ver Quiz', 'Secciones archivadas',
    ]);
    await press('Nueva evaluación');
    expect(mockRouter.push.mock.calls).toEqual([['/teacher-assessment/new']]);
  });

  it('opens the grades of a published one, and only them in an archived section', async () => {
    const published = { status: 'published', phase: 'open', title: 'Parcial' } as const;
    list.mockResolvedValue({ assessments: [summary(published)] });
    await show(<AssessmentsRoute />);
    await press('Notas de Parcial');
    expect(mockRouter.push.mock.calls).toEqual([['/teacher-assessment/40/grades']]);
    await screen.unmount();
    list.mockResolvedValue({ assessments: [summary({ ...published, isSectionArchived: true }), summary({ assessmentId: 41, title: 'Nunca publicada' })] });
    await show(<ArchivedAssessmentsRoute />);
    expect(list).toHaveBeenLastCalledWith('tok', 1, true);
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Volver', 'Notas de Parcial']);
    expect(screen.queryByText('Nunca publicada')).toBeNull();
  });

  it('deletes a draft after asking, once, and explains that it needs a connection', async () => {
    list.mockResolvedValue({ assessments: [summary()] });
    const remove = jest.spyOn(api, 'remove').mockRejectedValueOnce(offline()).mockResolvedValue(undefined);
    await show(<AssessmentsRoute />);
    await press(/^Eliminar el borrador/);
    expect(remove).not.toHaveBeenCalled();
    await press('Eliminar borrador');
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    const confirm = button('Eliminar borrador');
    list.mockResolvedValue({ assessments: [] });
    await settle(() => {
      fireEvent.press(confirm);
      fireEvent.press(confirm);
    });
    expect(remove).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Eliminaste el borrador «Evaluación Modelo ER».')).toBeTruthy();
    expect(screen.getByText('Aún no tienes evaluaciones')).toBeTruthy();
  });

  it('tells the draft that was kept', async () => {
    await show(<AssessmentsRoute />, { saved: 'draft', at: '1' });
    expect(screen.getByText(/^Tu borrador quedó guardado/)).toBeTruthy();
  });
});

describe('Crear evaluación (30)', () => {
  it('creates the draft with the chosen section, deck, times and effects', async () => {
    await show(<NewAssessmentRoute />, { section: '1' });
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Modelo ER' })));
    expect(screen.getByLabelText('Título').props.value).toBe('Evaluación Modelo ER');
    // CU-12 3a: 15 questions of a deck with two cards.
    expect(screen.getByLabelText('Preguntas (de 2)').props.value).toBe('2');
    expect(screen.getByText(/^Este mazo solo tiene 2 tarjetas/)).toBeTruthy();
    await write('Aciertos mínimos (%)', '70');
    await write('Tiempo total (min)', '20');
    await settle(() => fireEvent.press(screen.getByRole('checkbox', { name: /^Mostrar la nota/ })));
    const save = button('Revisar preguntas');
    await settle(() => {
      fireEvent.press(save);
      fireEvent.press(save);
    });
    expect(create.mock.calls).toEqual([
      ['tok', 1, {
        sectionId: 1, deckId: 1, questionCount: 2, title: 'Evaluación Modelo ER', minMastery: 70, totalTimeMin: 20, timePerQuestionSec: null,
        opensAt: null, closesAt: null, updatesCards: true, createsPlan: true, allowsRetake: true, showGrade: true,
      }],
    ]);
    expect(mockRouter.replace.mock.calls).toEqual([['/teacher-assessment/40?created=2&requested=2']]);
  });

  it('without connection it says why and keeps what was written; the retry does not create it twice', async () => {
    create.mockRejectedValueOnce(offline());
    await show(<NewAssessmentRoute />, { section: '1' });
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Modelo ER' })));
    await write('Título', 'Parcial 1');
    await press('Revisar preguntas');
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    expect(screen.getByLabelText('Título').props.value).toBe('Parcial 1');
    expect(mockUnsaved).toBe(true);
    list.mockResolvedValue({ assessments: [summary({ title: 'Parcial 1' })] });
    await press('Revisar preguntas');
    expect(create).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it('a retry never takes a draft that was already there, however alike', async () => {
    // Same deck and settings as the one being created, with fewer questions.
    const older = summary({ assessmentId: 7, questionCount: 1 });
    list.mockResolvedValue({ assessments: [older] });
    create.mockRejectedValueOnce(offline());
    await show(<NewAssessmentRoute />, { section: '1' });
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Modelo ER' })));
    await press('Revisar preguntas');
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    await press('Revisar preguntas');
    expect(create).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace.mock.calls).toEqual([['/teacher-assessment/40?created=2&requested=2']]);
  });

  it('looks for no draft when the server refused the first try', async () => {
    create.mockRejectedValueOnce(new ApiError(409, 'DECK_NOT_ASSIGNED', 'El mazo ya no está asignado.'));
    await show(<NewAssessmentRoute />, { section: '1' });
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Modelo ER' })));
    await press('Revisar preguntas');
    expect(screen.getByText('El mazo ya no está asignado.')).toBeTruthy();
    // Another tab made one alike meanwhile.
    list.mockResolvedValue({ assessments: [summary({ assessmentId: 39 })] });
    await press('Revisar preguntas');
    expect(create).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace.mock.calls).toEqual([['/teacher-assessment/40?created=2&requested=2']]);
  });

  it('sends nothing until it knows which drafts were there', async () => {
    list.mockRejectedValueOnce(offline()).mockResolvedValue({ assessments: [summary({ assessmentId: 7 })] });
    await show(<NewAssessmentRoute />, { section: '1' });
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Modelo ER' })));
    await press('Revisar preguntas');
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    await press('Revisar preguntas');
    expect(create).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace.mock.calls).toEqual([['/teacher-assessment/40?created=2&requested=2']]);
  });

  it('says that a section has no decks, and what the server did not accept', async () => {
    create.mockRejectedValue(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { deckId: 'Elige un mazo asignado a esta sección.' }));
    await show(<NewAssessmentRoute />, { section: '2' });
    expect(screen.getByText(/^Esta sección aún no tiene mazos asignados/)).toBeTruthy();
    await press(/^Sección:/);
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'SI3 · Sección 1 · 2026-II' })));
    await press('Mazo: sin indicar');
    await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Normalización' })));
    await press('Revisar preguntas');
    expect(screen.getByText('Elige un mazo asignado a esta sección.')).toBeTruthy();
  });

  it('opens a draft again and sends only what changed', async () => {
    jest.spyOn(api, 'detail').mockResolvedValue({ assessment: assessment() });
    const update = jest.spyOn(api, 'update').mockResolvedValue({ assessment: assessment() });
    await show(<EditAssessmentRoute />, { assessmentId: '40' });
    expect(screen.queryByRole('button', { name: /^Mazo/ })).toBeNull();
    await write('Aciertos mínimos (%)', '90');
    await press('Guardar cambios');
    expect(update.mock.calls).toEqual([['tok', 1, 40, { minMastery: 90 }]]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('a draft whose closing date went by still saves the rest', async () => {
    jest.spyOn(api, 'detail').mockResolvedValue({ assessment: assessment({ closesAt: '2026-01-10T12:00:00' }) });
    const update = jest.spyOn(api, 'update').mockResolvedValue({ assessment: assessment() });
    await show(<EditAssessmentRoute />, { assessmentId: '40' });
    expect(screen.getByText('La fecha de cierre ya pasó: para publicarla hará falta una posterior.')).toBeTruthy();
    await write('Título', 'Parcial 1');
    await press('Guardar cambios');
    expect(update.mock.calls).toEqual([['tok', 1, 40, { title: 'Parcial 1' }]]);
  });

  it('once it opened, leaves out what the server no longer lets change', async () => {
    const open = assessment({ status: 'published', phase: 'open', opensAt: '2026-01-10T12:00:00', closesAt: '2099-01-10T12:00:00' });
    jest.spyOn(api, 'detail').mockResolvedValue({ assessment: open });
    const update = jest.spyOn(api, 'update').mockResolvedValue({ assessment: open });
    await show(<EditAssessmentRoute />, { assessmentId: '40' });
    expect(screen.getByText(LOCKED)).toBeTruthy();
    expect(screen.queryByLabelText('Aciertos mínimos (%)')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Abre/ })).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    await settle(() => fireEvent.press(screen.getByRole('link', { name: /^Quitar la fecha/ })));
    await press('Guardar cambios');
    expect(update).not.toHaveBeenCalled();
    expect(screen.getAllByText('Fija la fecha de cierre.')[0]).toBeTruthy();
  });
});
