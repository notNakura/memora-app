// The whole session over the real SQLite schema: only the router, the signed-in user and the network are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { registerSyncRunner } from '../../../services/sync/requestSync';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockRouter = { canGoBack: () => true, back: jest.fn(), replace: jest.fn() };
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('crypto')>('crypto').randomUUID() }));
const mockStored = new Map<string, string>();
const mockStore = { getItemAsync: jest.fn(), setItemAsync: jest.fn() };
jest.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => mockStore.getItemAsync(key),
  setItemAsync: (key: string, value: string) => mockStore.setItemAsync(key, value),
}));
const mockCall = jest.fn();
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 3 }, withAccess: mockCall }) }));
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
const mockHaptics = { selectionAsync: jest.fn(), notificationAsync: jest.fn(), impactAsync: jest.fn() };
jest.mock('expo-haptics', () => ({
  selectionAsync: async () => mockHaptics.selectionAsync(),
  notificationAsync: async (type: string) => mockHaptics.notificationAsync(type),
  impactAsync: async (style: string) => mockHaptics.impactAsync(style),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

import { ApiError } from '../../../services/api/client';
import { emptyPhone } from '../../../services/cardImages/__fixtures__/phoneFiles';
import { saveImage } from '../../../services/cardImages/files';
import { IMAGE_TEXTS } from '../../cardImages/useCardImage';
import { ReviewRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const start = new Date('2026-12-20T15:00:00.000Z');
const daysAgo = (days: number) => new Date(start.getTime() - days * 86_400_000).toISOString();

let appState: (state: string) => void;
const sync = jest.fn(async () => undefined);
let unregister: () => void;
let db: Awaited<ReturnType<typeof openNodeDb>>;

/** Cards 10 (due, stability 10, average 6 s) and 20 (new) of the shared fixture, both added by the student. */
beforeEach(async () => {
  jest.clearAllMocks();
  mockStored.clear();
  mockStore.getItemAsync.mockImplementation(async (key: string) => mockStored.get(key) ?? null);
  mockStore.setItemAsync.mockImplementation(async (key: string, value: string) => void mockStored.set(key, value));
  unregister = registerSyncRunner(sync);
  jest.useFakeTimers({ now: start, doNotFake: ['nextTick', 'queueMicrotask'] });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const previous = appState;
    appState = (state) => {
      previous?.(state);
      listener(state as never);
    };
    return { remove: () => undefined } as never;
  });
  appState = undefined as never;
  db = await openNodeDb();
  mockDb = db.db;
  seedTwoInstitutions(db.raw);
  db.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 1), (3, 2);
    UPDATE card SET front = '¿Qué es una entidad?', back = 'Un objeto del que se guarda información' WHERE card_id = 10;
    UPDATE card SET front = 'I ____ to school', back = 'go', type = 'cloze' WHERE card_id = 20;
    UPDATE card_state SET status = 'review', stability = 10, difficulty = 5, avg_response_ms = 6000,
      last_review_at = '${daysAgo(12)}', due_at = '${daysAgo(2)}' WHERE card_id = 10;`);
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function open() {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ReviewRoute />
    </SafeAreaProvider>,
  );
  await settle();
  await wait(NEW_FACE_MS);
}
/** Lets the chained database reads of one action finish. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 200; i++) await Promise.resolve();
  });
/** Taps right after a face appears are ignored, so each step leaves it on screen for a moment. */
const NEW_FACE_MS = 600;
const tap = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};
const press = async (name: string | RegExp) => {
  await tap(name);
  await wait(NEW_FACE_MS);
};
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const logs = () => db.all<{ card_id: number; rating: number; response_time_ms: number }>('SELECT card_id, rating, response_time_ms FROM review_log ORDER BY rowid');

it('measures the answer without the background, shows real intervals and saves each rating at once', async () => {
  await open();
  expect(screen.getByText('¿Qué es una entidad?')).toBeTruthy();
  expect(screen.getByText('1 / 2')).toBeTruthy();
  expect(screen.queryByText('Un objeto del que se guarda información')).toBeNull();
  expect(screen.queryByText(/\d+ s/)).toBeNull();

  await wait(4000 - NEW_FACE_MS);
  await act(async () => appState('background'));
  await wait(60_000);
  await act(async () => appState('active'));
  await wait(5000);
  await press('Ver respuesta');
  expect(screen.getByText('Un objeto del que se guarda información')).toBeTruthy();
  expect(screen.getByText('Respondiste en 9 s · tu promedio con esta tarjeta es 6 s')).toBeTruthy();
  expect(logs()).toEqual([]);

  const promised = Number(screen.getByRole('button', { name: /^Bien, en \d+ días$/ }).props.accessibilityLabel.match(/\d+/)[0]);
  await wait(20_000);
  await press(/^Bien/);
  expect(logs()).toEqual([{ card_id: 10, rating: 3, response_time_ms: 9000 }]);
  const [saved] = db.all<{ last_review_at: string; due_at: string }>('SELECT last_review_at, due_at FROM card_state WHERE card_id = 10');
  expect((Date.parse(saved.due_at) - Date.parse(saved.last_review_at)) / 86_400_000).toBe(promised);
  expect(db.all('SELECT table_name FROM pending_change ORDER BY change_id')).toEqual([{ table_name: 'review_log' }, { table_name: 'card_state' }, { table_name: 'streak' }]);
  expect(mockHaptics.notificationAsync).toHaveBeenCalledTimes(1);

  // Leaving halfway keeps the answer and sends it.
  expect(screen.getByText('2 / 2')).toBeTruthy();
  await press('Cerrar repaso');
  expect(mockRouter.back).toHaveBeenCalled();
  await screen.unmount();
  // The automatic sync, which tries again if it fails.
  expect(sync).toHaveBeenCalledTimes(1);
  await open();
  expect(screen.getByLabelText('I espacio en blanco to school')).toBeTruthy();
  expect(screen.getByText('1 / 1')).toBeTruthy();
});

it('ignores the second tap of a double tap, both when the card turns and when the next one appears', async () => {
  await open();
  await tap('Ver respuesta');
  await wait(300);
  await tap(/^Fácil/);
  expect(logs()).toEqual([]);
  expect(screen.getByText('Un objeto del que se guarda información')).toBeTruthy();

  await wait(300);
  await tap(/^Fácil/);
  expect(logs()).toHaveLength(1);
  await wait(300);
  await tap('Ver respuesta');
  expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
  await wait(300);
  await tap('Ver respuesta');
  expect(screen.getByRole('button', { name: /^Fácil/ })).toBeTruthy();
});

it('shows a failed card again in the same session and ends with the summary of the day', async () => {
  await open();
  await press('Ver respuesta');
  await press(/^Otra vez, en \d+ min$/);
  expect(mockHaptics.impactAsync).toHaveBeenCalledWith('light');
  expect(screen.getByLabelText('I espacio en blanco to school')).toBeTruthy();
  await press('Ver respuesta');
  await press(/^Fácil/);
  expect(screen.getByText('¿Qué es una entidad?')).toBeTruthy();
  expect(screen.getByText('2 / 2')).toBeTruthy();
  await press('Ver respuesta');
  await press(/^Bien, en \d+ días?$/);
  expect(screen.getByText('¡Repaso de hoy completo!')).toBeTruthy();
  expect(screen.getByLabelText('2 tarjetas repasadas')).toBeTruthy();
  expect(screen.getByLabelText('1 tarjeta nueva')).toBeTruthy();
  expect(screen.getByLabelText('1 tarjeta con Otra vez')).toBeTruthy();
  expect(logs().map((l) => [l.card_id, l.rating])).toEqual([[10, 1], [20, 4], [10, 3]]);
  await press('Listo');
  expect(mockRouter.back).toHaveBeenCalled();
});

it('offers four options, or writing when the card asks for it, and turns without an answer too', async () => {
  db.raw.exec(`INSERT INTO card_option (card_id, text, is_correct) VALUES (10, 'Un objeto del que se guarda información', 1),
    (10, 'Una acción', 0), (10, 'Un tipo de dato', 0), (10, 'Una restricción', 0), (10, 'Un índice', 0);
    UPDATE card_state SET status = 'review', format = 'typing', stability = 9, difficulty = 5,
      last_review_at = '${daysAgo(10)}', due_at = '${daysAgo(1)}' WHERE card_id = 20;`);
  await open();
  expect(screen.getAllByRole('radio')).toHaveLength(4);
  await fireEvent.press(screen.getAllByRole('radio').find((o) => !o.props.accessibilityLabel.startsWith('Un objeto'))!);
  await press('Comprobar');
  expect(screen.getByText(/^Elegiste: /)).toBeTruthy();
  expect(screen.getByText('No es la correcta.')).toBeTruthy();
  // The student decides the rating: all four stay available.
  expect(screen.getAllByRole('button', { name: /, en / })).toHaveLength(4);
  await press(/^Difícil/);

  expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Escribe la respuesta'), 'GO.');
  await press('Comprobar');
  expect(screen.getByText('Escribiste: GO.')).toBeTruthy();
  expect(screen.getByText('Respuesta correcta.')).toBeTruthy();
});

// The format makes no difference: with "typing" the steps used to disappear and had to be written from memory.
it.each(['choice', 'typing'])('orders the steps of an "ordenar" card by tapping them (format %s)', async (format) => {
  const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  db.raw.exec(`UPDATE card SET type = 'ordering', front = 'Ordena las formas normales', back = '1FN|2FN|3FN' WHERE card_id = 10;
    UPDATE card_state SET format = '${format}' WHERE card_id = 10`);
  await open();
  expect(said).toHaveBeenLastCalledWith('Tarjeta 1 de 2. Ordena las formas normales. 3 pasos para tocar en orden');
  const shown = screen.getAllByText(/^\dFN$/).map((t) => t.props.children);
  expect(shown).not.toEqual(['1FN', '2FN', '3FN']);

  await tap('2FN, sin número');
  expect(said).toHaveBeenLastCalledWith('Paso 1: 2FN.');
  await tap('1FN, sin número');
  // Not every step has its number yet: it can only be turned without an answer.
  expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
  await tap('3FN, sin número');
  expect(said).toHaveBeenLastCalledWith('Paso 3: 3FN. Ya puedes comprobar.');
  expect(screen.getAllByText(/^\dFN$/).map((t) => t.props.children)).toEqual(shown);

  await press('Comprobar');
  expect(screen.getByText('Tu orden no es el correcto:')).toBeTruthy();
  expect(screen.getByLabelText('Paso 1: 2FN. No va en este lugar')).toBeTruthy();
  expect(screen.getByLabelText('Paso 1: 1FN')).toBeTruthy();
  expect(mockHaptics.impactAsync).toHaveBeenCalledWith('light');
  // The student decides the rating: all four stay available.
  expect(screen.getAllByRole('button', { name: /, en / })).toHaveLength(4);
});

it('corrects the order of two steps before checking it', async () => {
  db.raw.exec("UPDATE card SET type = 'ordering', back = '1FN|2FN|3FN' WHERE card_id = 10");
  await open();
  for (const step of ['1FN', '3FN', '2FN']) await tap(`${step}, sin número`);
  await tap('Paso 2: 3FN');
  await tap('Paso 3: 2FN');
  await tap('2FN, sin número');
  await tap('3FN, sin número');
  await press('Comprobar');
  expect(screen.getByText('Los ordenaste bien.')).toBeTruthy();
  expect(screen.getByLabelText('Paso 3: 3FN')).toBeTruthy();
  await press(/^Fácil/);
  expect(logs()).toMatchObject([{ card_id: 10, rating: 4 }]);
});

it('explains why the card is in the queue without losing the session', async () => {
  db.raw.exec(`INSERT INTO review_log (review_id, student_id, card_id, occurred_at, source, rating, applied_rating, response_time_ms, new_stability, new_difficulty)
    VALUES ('last', 3, 10, '${daysAgo(12)}', 'review', 3, 2, 13000, 10, 5)`);
  await open();
  await press('Ver respuesta');
  await fireEvent.press(screen.getByRole('link', { name: '¿Por qué veo esta tarjeta?' }));
  await settle();
  expect(screen.getByLabelText('Último repaso: Hace 12 días')).toBeTruthy();
  expect(screen.getByLabelText('La recuerdas al: 88 %')).toBeTruthy();
  expect(screen.getByText('Tu meta: 90 %')).toBeTruthy();
  expect(screen.getByText(/bajó de tu meta, por eso aparece hoy.*tardaste 13 s, más del doble de tu promedio/)).toBeTruthy();
  // A double tap on "Entendido" does not rate the card with the button behind it.
  await tap('Entendido');
  expect(screen.queryByText('Tu meta: 90 %')).toBeNull();
  await wait(250);
  await tap(/^Fácil/);
  expect(logs()).toHaveLength(1);
  await wait(NEW_FACE_MS);
  await press(/^Bien/);
  expect(logs()).toHaveLength(2);

  await press('Ver respuesta');
  await fireEvent.press(screen.getByRole('link', { name: '¿Por qué veo esta tarjeta?' }));
  await settle();
  expect(screen.getByLabelText('Último repaso: Todavía no')).toBeTruthy();
  expect(screen.getByText(/^Es una tarjeta nueva/)).toBeTruthy();
  expect(screen.queryByText(/Tu meta/)).toBeNull();
});

it('says when there is nothing to review', async () => {
  db.raw.exec('DELETE FROM deck_subscription');
  await open();
  expect(screen.getByText('No tienes tarjetas por repasar')).toBeTruthy();
  await press('Volver');
  expect(mockRouter.back).toHaveBeenCalled();
});

it('keeps the card when saving fails and goes on when a sync suspends its institution', async () => {
  await open();
  await press('Ver respuesta');
  db.raw.exec("CREATE TRIGGER full BEFORE INSERT ON review_log BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
  await press(/^Bien/);
  expect(screen.getByText('No pudimos guardar tu respuesta. Elige de nuevo.')).toBeTruthy();
  db.raw.exec("DROP TRIGGER full; UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  await press(/^Bien/);
  expect(screen.getByText(/Esta institución está suspendida/)).toBeTruthy();
  expect(screen.getByLabelText('I espacio en blanco to school')).toBeTruthy();
  expect(logs()).toEqual([]);
});

it('reports the card from its answer, and the session goes on where it was', async () => {
  await open();
  expect(screen.queryByRole('link', { name: /^Reportar error en «.+»$/ })).toBeNull();
  await press('Ver respuesta');
  await fireEvent.press(screen.getByRole('link', { name: /^Reportar error en «.+»$/ }));
  expect(screen.getByText('Respuesta: Un objeto del que se guarda información')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'La pregunta es confusa' }));
  await tap('Enviar reporte');
  // The rating buttons were under Enviar reporte: the second tap of a double one does not grade the card.
  await tap(/^Bien/);
  expect(logs()).toEqual([]);
  expect(db.all('SELECT card_id, reporter_id, reason, description FROM error_report')).toEqual([
    { card_id: 10, reporter_id: 3, reason: 'confusing', description: null },
  ]);
  await wait(NEW_FACE_MS);
  await press(/^Bien/);
  expect(logs()).toHaveLength(1);
  // The notice of the report belonged to the previous card.
  await press('Ver respuesta');
  expect(screen.getByRole('link', { name: /^Reportar error en «.+»$/ })).toBeTruthy();
});

describe('image with covered zones', () => {
  const file = { bytes: new Uint8Array([1]), type: 'image/jpeg' };
  const ZONES = [
    { x: 0.1, y: 0.2, width: 0.25, height: 0.1, text: 'Núcleo' },
    { x: 0.5, y: 0.6, width: 0.2, height: 0.1, text: 'Membrana' },
  ];
  beforeEach(() => {
    emptyPhone();
    db.raw.prepare("UPDATE card SET type = 'image_occlusion', front = 'Partes de la célula', back = 'Núcleo · Membrana', image_id = 'img', image_zones = ? WHERE card_id = 10").run(JSON.stringify(ZONES));
    db.raw.exec("UPDATE card_state SET format = 'typing' WHERE card_id = 10");
  });
  /** A photo taken upright: its height is the largest side. */
  const load = async () => {
    // The image cannot be reached by its name: it is part of the one of the whole picture.
    const image = screen.container.queryAll((node) => node.type === 'Image')[0];
    await fireEvent(image, 'load', { nativeEvent: { source: { width: 600, height: 800 } } });
  };
  const everything = () => JSON.stringify(screen.toJSON());

  it('covers the zones until the answer, also for a screen reader, and works without a connection', async () => {
    await saveImage(3, 'img', file);
    const announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await open();
    // Nothing is seen before knowing its size: the zones would not be covered.
    expect(screen.queryByText('1')).toBeNull();
    await wait(30_000);
    await load();
    const picture = screen.getByRole('image', { name: 'Imagen con 2 zonas tapadas' });
    expect(picture).toHaveStyle({ aspectRatio: 0.75 });
    expect(screen.getByText('1')).toBeTruthy();
    expect(everything()).not.toMatch(/Núcleo|Membrana/);
    expect(announced.mock.calls.flat().join()).not.toMatch(/Núcleo|Membrana/);
    // Nothing to write, even when the card asked for it before.
    expect(screen.queryByLabelText('Escribe la respuesta')).toBeNull();
    await wait(4000);
    await press('Ver respuesta');
    expect(screen.getByRole('image', { name: 'Imagen con 2 zonas destapadas' })).toBeTruthy();
    expect(screen.getByLabelText('Zona 1: Núcleo')).toBeTruthy();
    expect(screen.getByLabelText('Zona 2: Membrana')).toBeTruthy();
    expect(announced).toHaveBeenLastCalledWith('Respuesta: Núcleo, Membrana');
    // The time before seeing the image does not count.
    expect(screen.getByText(/^Respondiste en 4 s/)).toBeTruthy();
    await press(/^Bien/);
    expect(logs()).toHaveLength(1);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it('says that the image is missing, tries again, and lets go on without rating the card', async () => {
    mockCall.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
    await open();
    expect(screen.getByText(IMAGE_TEXTS.offline)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver respuesta' })).toBeTruthy();
    await press('Dejarla para después');
    expect(screen.getByText(/^Dejaste una tarjeta para después/)).toBeTruthy();
    expect(screen.getByLabelText('I espacio en blanco to school')).toBeTruthy();
    await press('Ver respuesta');
    await press(/^Fácil/);
    expect(screen.getByText('¡Repaso de hoy completo!')).toBeTruthy();
    expect(logs().map((l) => l.card_id)).toEqual([20]);
    await screen.unmount();

    await open();
    mockCall.mockResolvedValue(file);
    await press('Reintentar la descarga de la imagen');
    expect(screen.queryByText(IMAGE_TEXTS.offline)).toBeNull();
    await load();
    expect(screen.getByRole('image', { name: 'Imagen con 2 zonas tapadas' })).toBeTruthy();
  });
});

describe('Unidad dominada (16)', () => {
  /** Unit 1: card 10, one good review away from mastered, and card 11, mastered. Unit 2: card 12, new. */
  beforeEach(() => {
    db.raw.exec(`INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'U1'), (12, 1, 2, 'U2');
      INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (11, 1, 11, 'a', 'b'), (12, 1, 12, 'c', 'd');
      UPDATE card SET unit_id = 11 WHERE card_id = 10;
      INSERT INTO card_state (student_id, card_id, status, stability, difficulty, last_review_at, due_at)
        VALUES (3, 11, 'mastered', 40, 5, '${daysAgo(1)}', '${daysAgo(-39)}')`);
  });
  const almostMastered = () =>
    db.raw.exec(`UPDATE card_state SET status = 'review', stability = 20, avg_response_ms = 60000, last_review_at = '${daysAgo(22)}', due_at = '${daysAgo(2)}' WHERE card_id = 10`);
  const title = () => screen.queryByRole('header', { name: '¡Unidad 1 dominada!' });
  const review = async (rating: RegExp) => {
    await press(/^(Ver respuesta|Comprobar)$/);
    await press(rating);
  };

  it('appears when the last card of the unit is mastered, with the review saved, and the session goes on', async () => {
    almostMastered();
    await open();
    await press('Ver respuesta');
    await tap(/^Bien/);
    expect(title()).toBeTruthy();
    expect(screen.getByText('2 tarjetas')).toBeTruthy();
    expect(screen.getByText('Lo siguiente es la Unidad 2: sus tarjetas saldrán en tus repasos.')).toBeTruthy();
    expect(logs()).toHaveLength(1);
    expect(mockHaptics.notificationAsync).toHaveBeenCalledTimes(1);
    // The phone does not write badges, and the second tap of a double one does not leave the screen.
    expect(db.all("SELECT * FROM user_badge")).toEqual([]);
    await tap('Continuar');
    expect(title()).toBeTruthy();
    await wait(NEW_FACE_MS);
    await press('Continuar');
    expect(screen.getByText('2 / 2')).toBeTruthy();
    await review(/^Fácil/);
    await review(/^Fácil/);
    expect(screen.getByText('¡Repaso de hoy completo!')).toBeTruthy();
    expect(logs()).toHaveLength(3);
  });

  it('appears once, even when the application closes on it and the unit is lost and mastered again', async () => {
    almostMastered();
    await open();
    await review(/^Bien/);
    expect(title()).toBeTruthy();
    await screen.unmount();

    almostMastered();
    await open();
    await review(/^Bien/);
    expect(title()).toBeNull();
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(logs()).toHaveLength(2);
  });

  it('does not appear while a card of the unit is missing, and the unit is not even read when no card was mastered', async () => {
    almostMastered();
    db.raw.exec("UPDATE card_state SET status = 'review', stability = 20 WHERE card_id = 11");
    const read = jest.spyOn(mockDb, 'getAllAsync');
    const unitReads = () => read.mock.calls.filter(([sql]) => sql.includes('isOfCard')).length;
    await open();
    await review(/^Bien/);
    expect(title()).toBeNull();
    expect(unitReads()).toBe(1);
    await review(/^Fácil/);
    expect(unitReads()).toBe(1);
    expect(screen.getByText('¡Repaso de hoy completo!')).toBeTruthy();
  });

  it('still appears when the phone cannot remember it, and never stops the session', async () => {
    almostMastered();
    mockStore.getItemAsync.mockRejectedValue(new Error('locked'));
    await open();
    await review(/^Bien/);
    expect(title()).toBeTruthy();
    await press('Continuar');
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });
});
