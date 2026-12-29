/**
 * @jest-environment node
 */
// Nuevo mazo (19) with the real local schema; only the server and the router are fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

// Whole journeys: a busy computer takes longer than the 5 s of Jest.
jest.setTimeout(20_000);

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), dismissTo: jest.fn() };
const mockSync = jest.fn();
let mockParams: { draft?: string };
let mockUnsaved: boolean;
let mockLeave: (event: object) => void;
const mockDispatch = jest.fn();
const mockPickCsv = jest.fn();
const mockSaveCsv = jest.fn(async (_name: string, _csv: string) => true);
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: mockDispatch }),
  usePreventRemove: (prevent: boolean, ask: typeof mockLeave) => {
    mockUnsaved = prevent;
    mockLeave = ask;
  },
}));
jest.mock('../../../services/sync/requestSync', () => ({ requestSync: () => mockSync() }));
jest.mock('../../../services/csvFile', () => ({ ...jest.requireActual('../../../services/csvFile'), pickCsv: () => mockPickCsv() }));
jest.mock('../../teacher-grades/saveCsv', () => ({ saveCsv: (name: string, csv: string) => mockSaveCsv(name, csv) }));
jest.mock('../useDeckScope', () => ({ useDeckScope: () => ({ userId: 3, institutionId: 1, role: 'student' }) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ withAccess: (fn: (token: string) => unknown) => fn('tok') }) }));

import { decksApi } from '../../../services/api/decks';
import { FILE_TEXTS } from '../../../services/csvFile';
import { runExclusive } from '../../../services/sync/database';
import { listDrafts, saveDraft } from '../../../services/sync/deckDrafts';
import { syncNow } from '../../../services/sync/syncNow';
import { CSV_TEXTS, readCardFile } from '../cardCsv';
import { EXAMPLE_CSV, EXAMPLE_NAME } from '../exampleFile';
import { DRAFT_TEXTS, NewDeckRoute } from '../formRoutes';
import { savedDeck } from '../savedDeck';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(button(name)));
const write = (label: string, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
const tab = (name: string) => settle(() => fireEvent.press(screen.getByRole('tab', { name })));

const LUIS = { userId: 3, institutionId: 1 };
/** The connection, without which nothing reaches the server. */
let online: boolean;
const pull = async () => {
  if (!online) throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
  return { cursor: 'c', tables: {} };
};
const sync = () => syncNow({ db: mockFixture.db, api: { push: jest.fn(), pull }, call: (fn) => fn('tok'), userId: 3, device: 'Web' });

let create: jest.SpyInstance;
let background: () => Promise<void>;
beforeEach(async () => {
  const listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as never);
  background = () => settle(() => listen.mock.calls.at(-1)![1]('background'));
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'Dependencias');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active');
    PRAGMA foreign_keys = ON;`);
  jest.clearAllMocks();
  mockParams = {};
  online = true;
  mockSync.mockImplementation(sync);
  create = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 40 } });
});
const show = async () => {
  const view = await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <NewDeckRoute />
    </SafeAreaProvider>,
  );
  await settle();
  return view;
};
const writeCard = async (front: string, back: string) => {
  await press('Escribir tarjetas');
  await write('Pregunta', front);
  await write('Respuesta', back);
  await press('Guardar tarjeta');
};

it('writes the three kinds of cards, corrects one, removes another and publishes once in spite of a double tap', async () => {
  await show();
  await write('Nombre del mazo', 'Normalización');
  await press('Escribir tarjetas');
  await write('Pregunta', '¿Qué es 3FN?');
  await write('Respuesta', 'Una forma normal');
  await press('Agregar opción incorrecta');
  await write('Opción incorrecta 1', 'Una tabla');
  await press('Unidad: Sin unidad');
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: '1 · Dependencias' })));
  await press('Guardar y escribir otra');

  // Same unit; the gap goes where the cursor is.
  await tab('Completar');
  await write('Frase', 'La  es única.');
  await settle(() => fireEvent(screen.getByLabelText('Frase'), 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } }));
  await press('Poner espacio en blanco');
  await write('Lo que va en el espacio', 'clave');
  await press('Guardar y escribir otra');

  await tab('Ordenar');
  await write('Pregunta', 'Ordena');
  await write('Paso 1', 'Uno');
  await press('Guardar tarjeta');
  expect(screen.getByText('Escribe al menos dos pasos.')).toBeTruthy();
  await write('Paso 2', 'Dos');
  await press('Guardar tarjeta');
  await writeCard('Sobra', 'x');

  await press(/^Tarjeta 1\. Pregunta y respuesta\. ¿Qué es 3FN\?/);
  await write('Respuesta', 'La tercera forma normal');
  await press('Guardar tarjeta');
  await press(/^Tarjeta 4\./);
  await press('Quitar tarjeta');
  await press('Quitar tarjeta');
  expect(screen.getByText('3 tarjetas')).toBeTruthy();

  await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Mi sección. Sección 1 · el profesor puede avalarlo' })));
  expect(mockUnsaved).toBe(true);
  await settle(() => {
    fireEvent.press(button('Publicar'));
    fireEvent.press(button('Publicar'));
  });
  expect(create.mock.calls).toEqual([
    ['tok', 1, {
      clientId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      subjectId: 1,
      name: 'Normalización',
      visibility: 'section',
      cards: [
        { type: 'basic', unitId: 11, front: '¿Qué es 3FN?', back: 'La tercera forma normal', options: [{ text: 'La tercera forma normal', isCorrect: true }, { text: 'Una tabla', isCorrect: false }] },
        { type: 'cloze', unitId: 11, front: 'La ____ es única.', back: 'clave', options: [] },
        { type: 'ordering', unitId: 11, front: 'Ordena', back: 'Uno | Dos', options: [] },
      ],
    }],
  ]);
  expect(mockSync).toHaveBeenCalledTimes(1);
  expect(mockUnsaved).toBe(false);
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/^\/student\/decks\?saved=published&at=\d+$/));
});

it('nothing can be changed while it is being published: it would be lost when the form closes', async () => {
  let answer: (deck: { deck: { deckId: number } }) => void = () => undefined;
  create.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await show();
  await write('Nombre del mazo', 'Original');
  await writeCard('a', 'b');
  await press('Guardar mazo');
  expect(button('Guardando…')).toBeTruthy();
  const name = screen.getByLabelText('Nombre del mazo');
  expect(name.props.editable).toBe(false);
  await press(/^Materia/);
  expect(button(/^Materia/).props.accessibilityState).toEqual({ disabled: true });
  expect(screen.queryByRole('radio', { name: 'SI III' })).toBeNull();
  expect(button('Escribir tarjetas').props.accessibilityState).toEqual({ disabled: true });
  for (const option of screen.getAllByRole('radio')) expect(option.props.accessibilityState).toMatchObject({ disabled: true });
  await settle(() => name.props.onChangeText?.('Corregido'));
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: /^Toda la institución/ })));
  await press('Escribir tarjetas');
  expect(screen.queryByLabelText('Pregunta')).toBeNull();
  await press(/^Tarjeta 1\./);
  expect(screen.queryByLabelText('Pregunta')).toBeNull();
  expect(screen.getByLabelText('Nombre del mazo').props.value).toBe('Original');
  expect(screen.getByRole('radio', { name: /^Solo yo/ }).props.accessibilityState).toMatchObject({ checked: true });
  await settle(() => answer({ deck: { deckId: 40 } }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=private/));
});

it('the button says Guardar when it is only for the person and Publicar when it is shared, and so does what is told later', async () => {
  await show();
  expect(button('Guardar mazo')).toBeTruthy();
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: /^Toda la institución/ })));
  expect(button('Publicar')).toBeTruthy();
  expect(savedDeck({ saved: 'private', at: '1' })?.notice).toBe('Tu mazo quedó guardado. Solo tú lo ves.');
  expect(savedDeck({ saved: 'published', at: '1' })?.notice).toBe('Tu mazo quedó publicado.');
});

it('says what is missing and does not publish', async () => {
  await show();
  await press('Guardar mazo');
  expect(screen.getByLabelText('Escribe el nombre del mazo. Agrega al menos una tarjeta.')).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
});

it('without connection it stays as a draft, which can be opened, corrected and is published when it is closed', async () => {
  online = false;
  const first = await show();
  await write('Nombre del mazo', 'Normalización');
  await writeCard('a', 'b');
  await press('Guardar mazo');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=queuedPrivate/));
  const [saved] = await listDrafts(mockFixture.db, LUIS);
  expect(saved).toMatchObject({ name: 'Normalización', status: 'queued', cardCount: 1 });
  await first.unmount();

  mockParams = { draft: saved.draftId };
  const second = await show();
  expect(screen.getByLabelText('Nombre del mazo').props.value).toBe('Normalización');
  expect(mockUnsaved).toBe(false);
  // The connection is back while the draft is open.
  online = true;
  await settle(sync);
  expect(create).not.toHaveBeenCalled();
  await second.unmount();
  await settle();
  expect(create).toHaveBeenCalledTimes(1);
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);

  await show();
  expect(screen.getByText(DRAFT_TEXTS.gone)).toBeTruthy();
});

it('a draft whose answer was lost cannot be opened until it is known whether it was published', async () => {
  const first = await show();
  await write('Nombre del mazo', 'Normalización');
  await writeCard('a', 'b');
  create.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
  await press('Guardar mazo');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=queuedPrivate/));
  await first.unmount();
  mockParams = { draft: (await listDrafts(mockFixture.db, LUIS))[0].draftId };
  await show();
  expect(screen.getByText(DRAFT_TEXTS.sent)).toBeTruthy();
  await settle(sync);
  const [one, two] = create.mock.calls.map(([, , body]) => body.clientId);
  expect(two).toBe(one);
});

it('an error of the server is shown in its card, and is gone once corrected', async () => {
  const view = await show();
  await write('Nombre del mazo', 'Normalización');
  await writeCard('a', 'b');
  await writeCard('c', 'd');
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { 'cards.1.back': 'Tarjeta 2: hay un carácter que no se puede guardar.' }));
  await press('Guardar mazo');
  expect(button('Tarjeta 2. Pregunta y respuesta. c. Hay un carácter que no se puede guardar.')).toBeTruthy();
  // It is kept with its reason: opened again, it shows the same.
  await view.unmount();
  mockParams = { draft: (await listDrafts(mockFixture.db, LUIS))[0].draftId };
  await show();
  await press('Corregir la tarjeta 2');
  await write('Respuesta', 'e');
  await press('Guardar tarjeta');
  expect(button('Tarjeta 2. Pregunta y respuesta. c')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Corregir la tarjeta 2' })).toBeNull();
});

it('leaving with changes asks first, in the form and in the card', async () => {
  await show();
  expect(mockUnsaved).toBe(false);
  await press('Escribir tarjetas');
  await write('Pregunta', 'a medias');
  await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
  expect(screen.getByLabelText('No has guardado esta tarjeta.')).toBeTruthy();
  await press('Seguir escribiendo');
  await write('Respuesta', 'b');
  await press('Guardar tarjeta');

  expect(mockUnsaved).toBe(true);
  await settle(() => mockLeave({ data: { action: { type: 'GO_BACK' } } }));
  expect(screen.getByText('No has guardado este mazo')).toBeTruthy();
  await press('Salir sin guardar');
  expect(mockUnsaved).toBe(false);
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
});

it('leaving can keep it as a draft, which is not published by itself', async () => {
  await show();
  await write('Nombre del mazo', 'A medias');
  await settle(() => mockLeave({ data: { action: { type: 'GO_BACK' } } }));
  await press('Guardar borrador');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=draft/));
  await settle(sync);
  expect(create).not.toHaveBeenCalled();
  expect(await listDrafts(mockFixture.db, LUIS)).toMatchObject([{ name: 'A medias', status: 'draft', cardCount: 0 }]);
});

it('what was written when the app went to the background is a draft, with the card half written', async () => {
  const first = await show();
  await background();
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  await write('Nombre del mazo', 'Redes');
  await writeCard('a', 'b');
  await press('Escribir tarjetas');
  await write('Pregunta', 'a medias');
  await background();
  // The phone closes the app: nothing else runs.
  await first.unmount();
  await settle(sync);
  expect(create).not.toHaveBeenCalled();
  const [saved] = await listDrafts(mockFixture.db, LUIS);
  expect(saved).toMatchObject({ name: 'Redes', status: 'draft', cardCount: 2 });

  mockParams = { draft: saved.draftId };
  await show();
  await press('Guardar mazo');
  expect(screen.getByLabelText('Falta completar la tarjeta 2.')).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  await press('Corregir la tarjeta 2');
  expect(screen.getByLabelText('Pregunta').props.value).toBe('a medias');
  await write('Respuesta', 'c');
  await press('Guardar tarjeta');
  await background();
  await press('Guardar mazo');
  expect(create).toHaveBeenCalledTimes(1);
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
});

it('leaving without saving after coming back from the background leaves the phone as it was', async () => {
  const leave = async () => {
    await settle(() => mockLeave({ data: { action: { type: 'GO_BACK' } } }));
    await press('Salir sin guardar');
  };
  const first = await show();
  await write('Nombre del mazo', 'Nuevo');
  await background();
  await leave();
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  await first.unmount();

  // One that was waiting for the connection goes back to it, and is published when the form closes.
  const deck = { name: 'En cola', subjectId: 1, visibility: 'private' as const, cards: [{ type: 'basic' as const, unitId: null, front: 'a', back: 'b', options: [] }] };
  await saveDraft(mockFixture.db, LUIS, 'd1', { deck, publish: true, newId: () => 'client-1' });
  mockParams = { draft: 'd1' };
  const second = await show();
  await write('Nombre del mazo', 'Otro nombre');
  await background();
  expect(await listDrafts(mockFixture.db, LUIS)).toMatchObject([{ name: 'Otro nombre', status: 'draft' }]);
  await leave();
  expect(await listDrafts(mockFixture.db, LUIS)).toMatchObject([{ name: 'En cola', status: 'queued' }]);
  await second.unmount();
  await settle();
  expect(create.mock.calls.map(([, , body]) => body.name)).toEqual(['En cola']);
});

describe('a card half written, given up after coming back from the background', () => {
  const card = { type: 'basic' as const, unitId: null, front: 'a', back: 'b', options: [] };
  const giveUpCard = async () => {
    await press('Escribir tarjetas');
    await write('Pregunta', 'a medias');
    await background();
    await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
    await press('Salir sin guardarla');
  };

  it('leaves no draft of a new deck', async () => {
    const view = await show();
    await giveUpCard();
    expect(mockUnsaved).toBe(false); // Nothing asks when leaving.
    await view.unmount();
    await settle();
    expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  });

  it('leaves in the queue the draft that was there, and it is published', async () => {
    await saveDraft(mockFixture.db, LUIS, 'd1', { deck: { name: 'En cola', subjectId: 1, visibility: 'private', cards: [card] }, publish: true, newId: () => 'client-1' });
    mockParams = { draft: 'd1' };
    const view = await show();
    await giveUpCard();
    expect(mockUnsaved).toBe(false);
    expect(await listDrafts(mockFixture.db, LUIS)).toMatchObject([{ name: 'En cola', status: 'queued', cardCount: 1 }]);
    await view.unmount();
    await settle();
    expect(create.mock.calls.map(([, , body]) => body)).toEqual([expect.objectContaining({ clientId: 'client-1', name: 'En cola', cards: [card] })]);
    expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  });

  it('is published too when the form closes before the draft is back in the queue', async () => {
    await saveDraft(mockFixture.db, LUIS, 'd1', { deck: { name: 'En cola', subjectId: 1, visibility: 'private', cards: [card] }, publish: true, newId: () => 'client-1' });
    mockParams = { draft: 'd1' };
    const view = await show();
    // The phone is slow to write: the turn of the database is taken.
    let free: () => void = () => undefined;
    await press('Escribir tarjetas');
    await write('Pregunta', 'a medias');
    await background();
    await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
    void runExclusive(mockFixture.db, () => new Promise<void>((resolve) => (free = resolve)));
    await press('Salir sin guardarla');
    await view.unmount();
    await settle(() => free());
    expect(create.mock.calls.map(([, , body]) => body.cards)).toEqual([[card]]);
  });

  it('is not in the copy of the other changes', async () => {
    await show();
    await write('Nombre del mazo', 'Redes');
    await giveUpCard();
    expect(await listDrafts(mockFixture.db, LUIS)).toMatchObject([{ name: 'Redes', cardCount: 0 }]);
  });
});

it('going to the background right when leaving without saving does not bring the draft back', async () => {
  await show();
  await write('Nombre del mazo', 'Nuevo');
  await background();
  await settle(() => mockLeave({ data: { action: { type: 'GO_BACK' } } }));
  await settle(() => {
    fireEvent.press(button('Salir sin guardar'));
    void background();
  });
  await background();
  expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
});

const TEACHER_SEES = /Tu profesor no ve este mazo; sí ve cuánto repasas en total\./;

it('without a section the deck is personal: it says who sees it and is saved out of any institution', async () => {
  mockFixture.raw.exec('DELETE FROM enrollment');
  await show();
  expect(screen.queryByRole('button', { name: /^Materia/ })).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.getByText(TEACHER_SEES)).toBeTruthy();
  await write('Nombre del mazo', 'Inglés');
  await writeCard('house', 'casa');
  await press('Guardar mazo');
  expect(create.mock.calls).toMatchObject([['tok', null, { name: 'Inglés', subjectId: null, visibility: 'private', cards: [{ unitId: null, front: 'house' }] }]]);
  expect(mockRouter.dismissTo.mock.calls[0][0]).toMatch(/saved=private/);
});

it('in a section a deck can also be personal: nobody else, no units, and back to the subject', async () => {
  await show();
  await write('Nombre del mazo', 'Inglés');
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: /^Mi sección/ })));
  await press(/^Materia: /);
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Sin materia (mazo propio)' })));
  expect(screen.getByText(TEACHER_SEES)).toBeTruthy();
  expect(button('Guardar mazo')).toBeTruthy();
  await writeCard('house', 'casa');
  // Offline it is a draft of no institution, opened again as it was.
  online = false;
  await press('Guardar mazo');
  expect(await listDrafts(mockFixture.db, { userId: 3, institutionId: null })).toMatchObject([{ name: 'Inglés', isPersonal: true, isPrivate: true, status: 'queued' }]);
  mockParams = { draft: (await listDrafts(mockFixture.db, LUIS))[0].draftId };
  await screen.unmount();
  await show();
  expect(button('Materia: Sin materia (mazo propio)')).toBeTruthy();
  await press(/^Materia: /);
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'SI III' })));
  expect(screen.getByRole('radio', { name: /^Solo yo/ }).props.accessibilityState.checked).toBe(true);
  online = true;
  await press('Guardar mazo');
  expect(create.mock.calls.at(-1)).toMatchObject(['tok', 1, { subjectId: 1, visibility: 'private' }]);
});

it('a long deck draws only the cards in view', async () => {
  await show();
  await press('Escribir tarjetas');
  for (let i = 0; i < 40; i++) {
    await settle(() => {
      fireEvent.changeText(screen.getByLabelText('Pregunta'), `p${i}`);
      fireEvent.changeText(screen.getByLabelText('Respuesta'), `r${i}`);
    });
    await press('Guardar y escribir otra');
  }
  await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
  expect(screen.getByText('40 tarjetas')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /^Tarjeta \d+\. / }).length).toBeLessThan(40);
});

describe('importing a file', () => {
  const CSV = 'tipo;unidad;anverso;reverso\n;1;¿Qué es 2FN?;Una forma normal\n;7;¿Qué es 4FN?;Otra\ncompletar;;La ____ es única;clave\n';
  const importFile = async (text: string) => {
    mockPickCsv.mockResolvedValue({ name: 'tarjetas.csv', text });
    await press('Importar archivo');
    await press('Elegir archivo');
  };

  it('shows what the file has and adds only the valid rows after the written cards, without a connection', async () => {
    online = false;
    await show();
    await write('Nombre del mazo', 'Normalización');
    await writeCard('Escrita', 'A mano');
    await importFile(CSV);
    expect(screen.getByText('2 tarjetas válidas')).toBeTruthy();
    expect(screen.getByText('Fila 3')).toBeTruthy();
    expect(screen.getByText('La unidad «7» no existe en la materia.')).toBeTruthy();
    await press('Agregar 2 tarjetas');
    expect(screen.getByText('Se agregaron 2 tarjetas del archivo.')).toBeTruthy();
    expect(screen.getByText('3 tarjetas')).toBeTruthy();

    // As the rest of the form: the phone may close the app now.
    await background();
    const [{ draftId }] = await listDrafts(mockFixture.db, LUIS);
    await screen.unmount();
    mockParams = { draft: draftId };
    await show();
    await press('Guardar mazo');
    online = true;
    await settle(() => void sync());
    expect(create.mock.calls.at(-1)![2].cards).toEqual([
      { type: 'basic', unitId: null, front: 'Escrita', back: 'A mano', options: [] },
      { type: 'basic', unitId: 11, front: '¿Qué es 2FN?', back: 'Una forma normal', options: [] },
      { type: 'cloze', unitId: null, front: 'La ____ es única', back: 'clave', options: [] },
    ]);
  });

  it('gives an example that can be imported as it is, and says where it went or why not', async () => {
    expect(readCardFile(EXAMPLE_CSV, null)).toMatchObject({ problems: [], cards: [{ card: { type: 'basic' } }, { card: { type: 'cloze' } }, { card: { type: 'ordering' } }] });
    await show();
    await press('Importar archivo');
    mockSaveCsv.mockResolvedValueOnce(false);
    await press('Descargar ejemplo');
    expect(screen.queryByText(/^Guardamos/)).toBeNull();
    await press('Descargar ejemplo');
    expect(mockSaveCsv).toHaveBeenLastCalledWith(EXAMPLE_NAME, EXAMPLE_CSV);
    expect(screen.getByText(/^Guardamos «ejemplo-tarjetas-memora\.csv»/)).toBeTruthy();
    mockSaveCsv.mockRejectedValueOnce(new Error('denied'));
    await press('Descargar ejemplo');
    expect(screen.getByText(/^No pudimos guardar el ejemplo/)).toBeTruthy();
  });

  it('changes nothing when it is cancelled, in the files of the phone or in the preview', async () => {
    await show();
    mockPickCsv.mockResolvedValue(null);
    await press('Importar archivo');
    // The columns are explained before choosing.
    expect(screen.getByText('incorrecta_1, incorrecta_2, incorrecta_3')).toBeTruthy();
    await press('Elegir archivo');
    expect(button('Elegir archivo')).toBeTruthy();
    mockPickCsv.mockResolvedValue({ name: 'tarjetas.csv', text: CSV });
    await press('Elegir archivo');
    // Choosing none the second time leaves the preview as it was.
    mockPickCsv.mockResolvedValue(null);
    await press('Elegir otro archivo');
    expect(screen.getByText('2 tarjetas válidas')).toBeTruthy();
    await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
    expect(screen.queryByText('tarjetas.csv')).toBeNull();
    expect(screen.queryByText(/^\d+ tarjetas?$/)).toBeNull();
    expect(mockUnsaved).toBe(false);
    expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  });

  it('keeps what is written before showing the files of the phone, and takes it off when the person gives it up', async () => {
    await show();
    await writeCard('Escrita', 'A mano');
    let kept: unknown;
    mockPickCsv.mockImplementation(async () => {
      kept = await listDrafts(mockFixture.db, LUIS);
      return null;
    });
    await press('Importar archivo');
    await press('Elegir archivo');
    expect(kept).toMatchObject([{ status: 'draft', cardCount: 1 }]);
    await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
    expect(screen.getByText('1 tarjeta')).toBeTruthy();
    await settle(() => mockLeave({ data: { action: {} } }));
    await press('Salir sin guardar');
    expect(await listDrafts(mockFixture.db, LUIS)).toEqual([]);
  });

  it('explains a file that cannot be used and lets the person choose another', async () => {
    await show();
    await importFile('solo texto');
    expect(screen.getByRole('alert')).toHaveProp('accessibilityLabel', CSV_TEXTS.columns);
    mockPickCsv.mockRejectedValue(new Error('EIO'));
    await press('Elegir archivo');
    expect(screen.getByRole('alert')).toHaveProp('accessibilityLabel', FILE_TEXTS.unreadable);
    mockPickCsv.mockResolvedValue({ name: 'x.csv', text: 'A;' + 'B\nC;' });
    await press('Elegir archivo');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Agregar/ })).toBeTruthy();
  });

  it('opens the files of the phone once in spite of a double tap', async () => {
    await show();
    mockPickCsv.mockClear().mockResolvedValue(null);
    await press('Importar archivo');
    const choose = button('Elegir archivo');
    await settle(() => {
      fireEvent.press(choose);
      fireEvent.press(choose);
    });
    expect(mockPickCsv).toHaveBeenCalledTimes(1);
  });
});
