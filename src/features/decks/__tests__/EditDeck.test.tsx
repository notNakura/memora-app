/**
 * @jest-environment node
 */
// Editar mazo (19) with the real local schema; only the server and the router are fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

// Whole journeys: a busy computer takes longer than the 5 s of Jest.
jest.setTimeout(20_000);

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
const mockRouter = { canGoBack: () => true, back: jest.fn(), dismissTo: jest.fn() };
const mockSync = jest.fn(async () => undefined);
let mockOutcome: { offline: boolean; error?: string };
let mockUnsaved: boolean;
let mockParams: { deckId: string; card?: string };
const mockPickCsv = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: (prevent: boolean, ask: typeof mockLeave) => {
    mockUnsaved = prevent;
    mockLeave = ask;
  },
}));
jest.mock('../../../services/sync', () => ({
  ...jest.requireActual('../../../services/sync/deckDrafts'),
  requestSync: () => mockSync(), lastSyncOutcome: () => mockOutcome, newRecordId: () => 'id', ReadOnlyInstitutionError: class {},
}));
jest.mock('../../../services/csvFile', () => ({ ...jest.requireActual('../../../services/csvFile'), pickCsv: () => mockPickCsv() }));
jest.mock('../useDeckScope', () => ({ useDeckScope: () => ({ userId: 3, institutionId: 1, role: 'student' }) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ withAccess: (fn: (token: string) => unknown) => fn('tok') }) }));

import { decksApi } from '../../../services/api/decks';
import { readEdit } from '../../../services/sync/deckDrafts';
import { EDIT_TEXTS, EditDeckRoute } from '../formRoutes';
import { RECOVERED } from '../useDeckForm';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const press = (name: string | RegExp) => settle(() => fireEvent.press(screen.getByRole('button', { name })));
const write = (label: string, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
const sql = (text: string) => mockFixture.raw.exec(`PRAGMA foreign_keys = OFF; ${text}; PRAGMA foreign_keys = ON;`);

let update: jest.SpyInstance;
let mockLeave: (event: object) => void;
let background: () => Promise<void>;
beforeEach(async () => {
  const listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as never);
  background = () => settle(() => listen.mock.calls.at(-1)![1]('background'));
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  sql(`INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (6, 3, 1, 'Mis apuntes');
    INSERT INTO card (card_id, deck_id, type, front, back) VALUES (61, 6, 'basic', 'Uno', '1'), (62, 6, 'basic', 'Dos', '2'), (63, 6, 'image_occlusion', 'Mapa', 'Zona');
    INSERT INTO card_option (option_id, card_id, text, is_correct) VALUES (1, 61, '1', 1), (2, 61, '7', 0)`);
  jest.clearAllMocks();
  mockOutcome = { offline: false };
  mockParams = { deckId: '6' };
  update = jest.spyOn(decksApi, 'update').mockResolvedValue({ deck: { deckId: 6 } });
});
const show = async () => {
  const view = await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <EditDeckRoute />
    </SafeAreaProvider>,
  );
  await settle();
  return view;
};
const addCard = async (front: string, back: string) => {
  await press('Escribir tarjetas');
  await write('Pregunta', front);
  await write('Respuesta', back);
  await press('Guardar tarjeta');
};

it('opens with the deck of the server and saves only the card that changed', async () => {
  await show();
  expect(mockSync).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Nombre del mazo').props.value).toBe('Mis apuntes');
  expect(screen.queryByRole('button', { name: /^Materia/ })).toBeNull();
  await press(/^Tarjeta 1\./);
  await write('Respuesta', 'I');
  await press('Guardar tarjeta');
  expect(mockUnsaved).toBe(true);
  await press('Guardar cambios');
  expect(update.mock.calls).toEqual([
    ['tok', 1, 6, { cards: [{ cardId: 61, type: 'basic', unitId: null, front: 'Uno', back: 'I', options: [{ text: 'I', isCorrect: true }, { text: '7', isCorrect: false }] }] }],
  ]);
  expect(mockSync).toHaveBeenCalledTimes(2);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

it('an image card can be removed', async () => {
  await show();
  await press(/^Tarjeta 3\./);
  await press('Quitar tarjeta');
  await press('Quitar tarjeta');
  await press('Guardar cambios');
  expect(update.mock.calls[0][3]).toEqual({ deletedCardIds: [63] });
});

it('without connection it says so and does not open the copy of the phone', async () => {
  mockOutcome = { offline: true, error: NETWORK_ERROR_MESSAGE };
  await show();
  expect(screen.getByText(EDIT_TEXTS.offline)).toBeTruthy();
  mockOutcome = { offline: false };
  await press('Reintentar');
  expect(screen.getByLabelText('Nombre del mazo')).toBeTruthy();
});

it('an error of the server goes to its card, although only the changed ones were sent', async () => {
  await show();
  await addCard('Cuatro', '4');
  update.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { 'cards.0.front': 'Tarjeta 1: el texto no sirve.' }));
  await press('Guardar cambios');
  expect(screen.getByRole('button', { name: /^Tarjeta 4\..* El texto no sirve\.$/ })).toBeTruthy();
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('a retry after a lost answer does not add again the card that did arrive', async () => {
  await show();
  await addCard('Cuatro', '4');
  update.mockImplementationOnce(async () => {
    sql(`INSERT INTO card (card_id, deck_id, type, front, back) VALUES (64, 6, 'basic', 'Cuatro', '4')`);
    throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
  });
  await press('Guardar cambios');
  expect(screen.getByLabelText(EDIT_TEXTS.notSaved)).toBeTruthy();
  await write('Nombre del mazo', 'Repaso');
  await press('Guardar cambios');
  expect(update.mock.calls[1][3]).toEqual({ name: 'Repaso' });
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

it('a deck of another person cannot be edited', async () => {
  sql('UPDATE deck SET author_id = 2');
  await show();
  expect(screen.getByText(EDIT_TEXTS.gone)).toBeTruthy();
});

describe('a card removed from another phone', () => {
  const remove = (id: number) => sql(`UPDATE card SET is_active = 0 WHERE card_id = ${id}`);
  /** As memora-api src/decks/decks.service.ts. */
  const server = async (_token: string, _institution: number, _deck: number, patch: Parameters<typeof decksApi.update>[3]) => {
    const active = new Set((mockFixture.raw.prepare('SELECT card_id AS id FROM card WHERE is_active').all() as { id: number }[]).map((c) => c.id));
    const at = (patch.cards ?? []).findIndex((c) => c.cardId !== undefined && !active.has(c.cardId));
    if (at >= 0) throw new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { [`cards.${at}.cardId`]: `Tarjeta ${at + 1}: ya no está en el mazo.` });
    if (patch.deletedCardIds?.some((id) => !active.has(id))) throw new ApiError(400, 'VALIDATION', 'x', { deletedCardIds: 'Alguna ya no está.' });
    return { deck: { deckId: 6 } };
  };

  it('and corrected here is pointed out; without it, the rest is saved', async () => {
    await show();
    await press(/^Tarjeta 2\./);
    await write('Respuesta', 'II');
    await press('Guardar tarjeta');
    await write('Nombre del mazo', 'Repaso');
    remove(62);
    update.mockImplementation(server);
    await press('Guardar cambios');
    expect(screen.getByLabelText(EDIT_TEXTS.cardsGone)).toBeTruthy();
    await press('Corregir la tarjeta 2');
    await press('Quitar tarjeta');
    await press('Quitar tarjeta');
    await press('Guardar cambios');
    expect(update.mock.calls.at(-1)[3]).toEqual({ name: 'Repaso' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('and removed here too does not get in the way', async () => {
    await show();
    await press(/^Tarjeta 2\./);
    await press('Quitar tarjeta');
    await press('Quitar tarjeta');
    await write('Nombre del mazo', 'Repaso');
    remove(62);
    update.mockImplementation(server);
    await press('Guardar cambios');
    expect(update.mock.calls.map((c) => c[3])).toEqual([{ name: 'Repaso', deletedCardIds: [62] }, { name: 'Repaso' }]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});

it('what was written when the app went to the background is recovered over the deck as it is now', async () => {
  const view = await show();
  await background();
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: 1 }, 6)).toBeNull();
  await write('Nombre del mazo', 'Repaso');
  await press(/^Tarjeta 1\./);
  await write('Respuesta', '');
  await background();
  await view.unmount();

  sql(`UPDATE card SET back = 'II' WHERE card_id = 62; INSERT INTO card (card_id, deck_id, type, front, back) VALUES (64, 6, 'basic', 'Cuatro', '4')`);
  const again = await show();
  expect(screen.getByLabelText(RECOVERED)).toBeTruthy();
  expect(mockUnsaved).toBe(true);
  expect(screen.getByText('4 tarjetas')).toBeTruthy();
  await press('Guardar cambios');
  expect(screen.getByLabelText('Falta completar la tarjeta 1.')).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  await press('Corregir la tarjeta 1');
  await write('Respuesta', 'I');
  await press('Guardar tarjeta');
  await press('Guardar cambios');
  expect(update.mock.calls).toEqual([['tok', 1, 6, { name: 'Repaso', cards: [expect.objectContaining({ cardId: 61, back: 'I' })] }]]);
  await again.unmount();

  await show();
  expect(screen.queryByLabelText(RECOVERED)).toBeNull();
  await write('Nombre del mazo', 'Otro');
  await background();
  await settle(() => mockLeave({ data: { action: {} } }));
  await press('Salir sin guardar');
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: 1 }, 6)).toBeNull();
});

it('a card half written, given up after coming back from the background, is not offered again', async () => {
  const view = await show();
  await press(/^Tarjeta 1\./);
  await write('Respuesta', 'a medias');
  await background();
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: 1 }, 6)).not.toBeNull();
  await settle(() => fireEvent.press(screen.getAllByRole('button', { name: 'Volver' }).at(-1)!));
  await press('Salir sin guardarla');
  expect(mockUnsaved).toBe(false);
  await view.unmount();

  await show();
  expect(screen.queryByLabelText(RECOVERED)).toBeNull();
  expect(mockUnsaved).toBe(false);
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: 1 }, 6)).toBeNull();
});

it('opens on the card to correct; one that is no longer there leaves the deck', async () => {
  mockParams = { deckId: '6', card: '62' };
  const view = await show();
  expect(screen.getByLabelText('Pregunta').props.value).toBe('Dos');
  await write('Respuesta', 'II');
  await press('Guardar tarjeta');
  await press('Guardar cambios');
  expect(update.mock.calls[0][3]).toEqual({ cards: [expect.objectContaining({ cardId: 62, back: 'II' })] });
  await view.unmount();
  mockParams = { deckId: '6', card: '999' };
  await show();
  expect(screen.queryByLabelText('Pregunta')).toBeNull();
  expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeTruthy();
});

it('imports cards up to the 500 a deck can have, and sends only the new ones', async () => {
  sql(`WITH RECURSIVE n (i) AS (SELECT 100 UNION ALL SELECT i + 1 FROM n WHERE i < 594)
    INSERT INTO card (card_id, deck_id, type, front, back) SELECT i, 6, 'basic', 'Tarjeta ' || i, 'x' FROM n`);
  await show();
  mockPickCsv.mockResolvedValue({ name: 'mas.csv', text: 'A;1\nB;\nC;3\nD;4\n' });
  await press('Importar archivo');
  await press('Elegir archivo');
  expect(screen.getByText('3 tarjetas válidas')).toBeTruthy();
  expect(screen.getByLabelText('Un mazo puede tener hasta 500 tarjetas: solo caben 2, hasta la fila 3. Importa las demás en otro mazo.')).toBeTruthy();
  await press('Agregar 2 tarjetas');
  expect(screen.getByText('500 tarjetas')).toBeTruthy();
  await press('Guardar cambios');
  expect(update.mock.calls[0][3]).toEqual({
    cards: [
      { type: 'basic', unitId: null, front: 'A', back: '1', options: [] },
      { type: 'basic', unitId: null, front: 'C', back: '3', options: [] },
    ],
  });
});

it('a personal deck is corrected as such, with its changes kept and sent out of any institution', async () => {
  sql(`UPDATE deck SET subject_id = NULL WHERE deck_id = 6; DELETE FROM deck_assignment WHERE deck_id = 6`);
  await show();
  expect(screen.getByText('Es un mazo propio. Al corregirlo conservas tu progreso.')).toBeTruthy();
  expect(screen.queryByRole('radio')).toBeNull();
  await write('Nombre del mazo', 'Inglés');
  await background();
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: null }, 6)).toMatchObject({ form: { name: 'Inglés', isPersonal: true } });
  await press('Guardar cambios');
  expect(update.mock.calls).toEqual([['tok', null, 6, { name: 'Inglés' }]]);
  expect(await readEdit(mockFixture.db, { userId: 3, institutionId: null }, 6)).toBeNull();
});
