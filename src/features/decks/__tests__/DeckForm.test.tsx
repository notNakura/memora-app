/**
 * @jest-environment node
 */
// Nuevo mazo (19) with the real local schema; only the server and the router are fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
const mockRouter = { canGoBack: () => true, back: jest.fn(), dismissTo: jest.fn() };
const mockSync = jest.fn(async () => undefined);
let mockUnsaved: boolean;
let mockLeave: (event: object) => void;
const mockDispatch = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useNavigation: () => ({ dispatch: mockDispatch }),
  usePreventRemove: (prevent: boolean, ask: typeof mockLeave) => {
    mockUnsaved = prevent;
    mockLeave = ask;
  },
}));
jest.mock('../../../services/sync/requestSync', () => ({ requestSync: () => mockSync() }));
jest.mock('../useDeckScope', () => ({ useDeckScope: () => ({ userId: 3, institutionId: 1, role: 'student' }) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ withAccess: (fn: (token: string) => unknown) => fn('tok') }) }));

import { decksApi } from '../../../services/api/decks';
import { NewDeckRoute } from '../formRoutes';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(button(name)));
const write = (label: string, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
const tab = (name: string) => settle(() => fireEvent.press(screen.getByRole('tab', { name })));

let create: jest.SpyInstance;
beforeEach(async () => {
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'Dependencias');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active');
    PRAGMA foreign_keys = ON;`);
  jest.clearAllMocks();
  create = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 40 } });
});
const show = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <NewDeckRoute />
    </SafeAreaProvider>,
  );
  await settle();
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
    fireEvent.press(button('Publicar mazo'));
    fireEvent.press(button('Publicar mazo'));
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

it('says what is missing and does not publish; a retry after a lost answer repeats the clientId', async () => {
  await show();
  await press('Publicar mazo');
  expect(screen.getByLabelText('Escribe el nombre del mazo. Agrega al menos una tarjeta.')).toBeTruthy();
  expect(create).not.toHaveBeenCalled();

  await write('Nombre del mazo', 'Normalización');
  await writeCard('a', 'b');
  create.mockRejectedValueOnce(new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE));
  await press('Publicar mazo');
  expect(screen.getByLabelText(NETWORK_ERROR_MESSAGE)).toBeTruthy();
  expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  await press('Publicar mazo');
  const [first, second] = create.mock.calls.map(([, , body]) => body.clientId);
  expect(second).toBe(first);
});

it('an error of the server is shown in its card, and is gone once corrected', async () => {
  await show();
  await write('Nombre del mazo', 'Normalización');
  await writeCard('a', 'b');
  await writeCard('c', 'd');
  create.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { 'cards.1.back': 'Tarjeta 2: hay un carácter que no se puede guardar.' }));
  await press('Publicar mazo');
  expect(button('Tarjeta 2. Pregunta y respuesta. c. Hay un carácter que no se puede guardar.')).toBeTruthy();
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
  expect(screen.getByText('Si sales ahora, se pierde lo que escribiste.')).toBeTruthy();
  await press('Salir sin guardar');
  expect(mockUnsaved).toBe(false);
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
});

it('without a section there is no subject to choose, and it says what to do', async () => {
  mockFixture.raw.exec('DELETE FROM enrollment');
  await show();
  expect(screen.getByText('Aún no tienes materias')).toBeTruthy();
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
