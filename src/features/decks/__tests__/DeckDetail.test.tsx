/**
 * @jest-environment node
 */
// Detalle del mazo (18) with the real local schema and the real sync engine; only the server is fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { DeckDetail } from '../../../services/api/decks';
import type { OutgoingChange, SyncApi } from '../../../services/api/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { READ_ONLY_MESSAGE } from '../../../services/sync/recordChange';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { syncAfterChange } from '../../../services/sync/syncNow';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
const mockCall = jest.fn(async () => ({ bytes: new Uint8Array([1]), type: 'image/jpeg' }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 3 }, withAccess: mockCall }) }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID() }));
let mockPickDate: (event: { type: 'set' }, date: Date) => void;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: ({ onChange }: { onChange: typeof mockPickDate }) => {
    mockPickDate = onChange;
    return null;
  },
}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

import { saveExamDate } from '../deckDetail';
import { DeckDetailScreen } from '../DeckDetailScreen';
import { localDay, readDeckLists } from '../deckList';
import { examNote } from '../ExamDateCard';
import { copyName, DETAIL_TEXTS, useDeckDetail, type DeckClient } from '../useDeckDetail';

const STUDENT = 3;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
const inDays = (n: number) => localDay(new Date(Date.now() + n * 86_400_000));
const detail = (deckId: number, over: Partial<DeckDetail> = {}): DeckDetail => ({
  deckId,
  name: 'Normalización',
  description: null,
  visibility: 'institution',
  subject: { subjectId: 1, name: 'SI III' },
  authorName: 'Carla Rojas',
  isOwn: false,
  cardCount: 2,
  isEndorsed: true,
  sourceDeckId: null,
  endorsedBy: 'María Hernández',
  units: [{ unitId: 11, number: 1, name: 'Dependencias', cardCount: 1 }, { unitId: null, number: null, name: null, cardCount: 1 }],
  preview: [{ cardId: 90, type: 'basic', front: '¿Qué exige 3FN?', back: 'Sin dependencias transitivas.' }],
  ...over,
});

let fixture: Awaited<ReturnType<typeof openNodeDb>>;
let client: { detail: jest.Mock; copy: jest.Mock; rename: jest.Mock; delete: jest.Mock };
let online: boolean;
let sent: OutgoingChange[];
let subscribed: Record<string, unknown>[];
let unregister: () => void;

/** Rows the server has: decks 1 (assigned to the student), 5 (of the catalog) and 6 (their own). */
const deckRow = (deck_id: number, author_id: number, name: string) => ({ deck_id, author_id, subject_id: 1, name, author_name: 'Carla Rojas', visibility: 'institution', is_hidden: false, is_deleted: false });
const syncApi: SyncApi = {
  push: async (_token, { changes }) => {
    if (!online) throw offline();
    sent.push(...changes);
    for (const { op, payload } of changes) {
      subscribed = subscribed.filter((s) => s.deck_id !== payload.deck_id || op === 'update');
      if (op === 'insert') subscribed.push({ exam_date: null, ...payload });
      if (op === 'update') subscribed.forEach((s) => s.deck_id === payload.deck_id && Object.assign(s, payload));
    }
    return { results: changes.map((c) => ({ id: c.id, status: 'applied' as const })), conflicts: 0 };
  },
  pull: async () => {
    if (!online) throw offline();
    const catalog = subscribed.some((s) => s.deck_id === 5);
    return {
      cursor: 'c',
      tables: {
        deck_subscription: subscribed,
        deck: [deckRow(1, 2, 'Modelo ER'), deckRow(6, STUDENT, 'Mis apuntes'), ...(catalog ? [deckRow(5, 8, 'Normalización')] : [])],
        card: [{ card_id: 10, deck_id: 1, front: 'a', back: 'b' }, ...(catalog ? [{ card_id: 50, deck_id: 5, front: 'c', back: 'd' }] : [])],
      },
    };
  },
};

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  });

let diagnosticPending: boolean;
function Probe({ deckId, onOpenDeck }: { deckId: number; onOpenDeck: () => void }) {
  const deck = useDeckDetail(fixture.db, { userId: STUDENT, institutionId: 1, role: 'student', deckId }, client as DeckClient);
  return <DeckDetailScreen role="student" deck={deck} onBack={jest.fn()} onOpenDeck={onOpenDeck} onEdit={jest.fn()} onDeleted={onDeleted} onPractice={onPractice} diagnosticPending={diagnosticPending} report={(card) => <Text>{`Reportar ${card.cardId}`}</Text>} />;
}
const onOpenDeck = jest.fn();
const onDeleted = jest.fn();
const onPractice = jest.fn();
async function show(deckId: number) {
  const view = await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <Probe deckId={deckId} onOpenDeck={onOpenDeck} />
    </SafeAreaProvider>,
  );
  await settle();
  return view;
}
const button = (name: string) => screen.queryByRole('button', { name });
const press = (name: string) => settle(() => fireEvent.press(screen.getByRole('button', { name })));

beforeEach(async () => {
  fixture = await openNodeDb();
  seedTwoInstitutions(fixture.raw);
  fixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO academic_term (term_id, institution_id, name, starts_on, ends_on) VALUES (1, 1, '2026-2', '2026-09-01', '2027-01-31');
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active');
    INSERT INTO deck_assignment (deck_id, section_id, exam_date) VALUES (1, 1, '${inDays(20)}');
    INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (6, 3, 1, 'Mis apuntes');
    PRAGMA foreign_keys = ON;`);
  online = true;
  diagnosticPending = false;
  sent = [];
  subscribed = [];
  client = { detail: jest.fn(async (id: number) => detail(id)), copy: jest.fn(async () => 40), rename: jest.fn(async () => undefined), delete: jest.fn(async () => undefined) };
  const deps = { db: fixture.db, api: syncApi, call: <T,>(fn: (t: string) => Promise<T>) => fn('tok'), userId: STUDENT, device: 'Web' };
  unregister = registerSyncRunner(() => syncAfterChange(deps));
  onOpenDeck.mockClear();
  onDeleted.mockClear();
  onPractice.mockClear();
});
afterEach(() => unregister());

it('someone else’s deck: author, endorsement, units and preview; adding it downloads its cards, removing it keeps the progress', async () => {
  await show(5);
  expect(screen.getByText('Por Carla Rojas · SI III · 2 tarjetas')).toBeTruthy();
  expect(screen.getByText('Avalado por Prof. María Hernández')).toBeTruthy();
  expect(screen.getByText('1 · Dependencias')).toBeTruthy();
  expect(screen.getByText('Sin unidad')).toBeTruthy();
  // Only the question, until it is touched.
  expect(screen.queryByText('Sin dependencias transitivas.')).toBeNull();
  await press('¿Qué exige 3FN?');
  expect(screen.getByText('Sin dependencias transitivas.')).toBeTruthy();
  // The exam date belongs to the decks the person studies.
  expect(screen.queryByText('Mi fecha de examen')).toBeNull();

  await press('Agregar a mis mazos');
  expect(sent.map((c) => [c.op, c.payload])).toEqual([['insert', { student_id: STUDENT, deck_id: 5 }]]);
  expect(fixture.all('SELECT card_id FROM card WHERE deck_id = 5')).toEqual([{ card_id: 50 }]);
  expect(button('Agregar a mis mazos')).toBeNull();
  expect(screen.getByText('Mi fecha de examen')).toBeTruthy();

  fixture.raw.exec("INSERT INTO card_state (student_id, card_id, status, stability, difficulty) VALUES (3, 50, 'mastered', 30, 5)");
  await press('Quitar de mis mazos');
  expect(screen.getByText(DETAIL_TEXTS.removed)).toBeTruthy();
  // The deck left the phone with the sync, and the screen still shows it.
  expect(fixture.all('SELECT deck_id FROM deck WHERE deck_id = 5')).toEqual([]);
  expect(fixture.all('SELECT status FROM card_state WHERE card_id = 50')).toEqual([{ status: 'mastered' }]);
  expect(button('Agregar a mis mazos')).toBeTruthy();
});

it('the preview shows the image of a card and its zones: of the catalog when there is a connection, and of the phone without it', async () => {
  const zones = [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2, text: 'Núcleo' }, { x: 0.5, y: 0.5, width: 0.2, height: 0.2, text: 'Membrana' }];
  const card = { cardId: 90, type: 'image_occlusion', front: 'La célula', back: 'Núcleo · Membrana', imageId: 'img', zones };
  client.detail.mockResolvedValue(detail(5, { preview: [card] }));
  const view = await show(5);
  await press('La célula');
  expect(screen.getByRole('image', { name: 'Imagen con 2 zonas destapadas' })).toBeTruthy();
  expect(screen.getByLabelText('Zona 2: Membrana')).toBeTruthy();
  await view.unmount();

  mockCall.mockClear();
  fixture.raw.prepare("UPDATE card SET type = 'image_occlusion', image_id = 'img', image_zones = ? WHERE card_id = 10").run(JSON.stringify(zones.slice(0, 1)));
  client.detail.mockRejectedValue(offline());
  await show(1);
  await press('a');
  expect(screen.getByRole('image', { name: 'Imagen con 1 zona destapada' })).toBeTruthy();
  expect(mockCall).not.toHaveBeenCalled();
});

it('if the connection drops while adding, it says when the cards will arrive', async () => {
  await show(5);
  online = false;
  await press('Agregar a mis mazos');
  expect(screen.getByText('Agregado a tus mazos. Sus tarjetas se descargarán cuando haya conexión.')).toBeTruthy();
  expect(button('Quitar de mis mazos')).toBeTruthy();
});

it('assigned and own decks cannot be added nor removed, and open without connection', async () => {
  online = false;
  client.detail.mockRejectedValue(offline());
  const view = await show(1);
  expect(screen.getByText('Modelo ER')).toBeTruthy();
  expect(screen.getByText(DETAIL_TEXTS.offline)).toBeTruthy();
  expect(button('Agregar a mis mazos')).toBeNull();
  expect(button('Quitar de mis mazos')).toBeNull();
  await view.unmount();

  await show(6);
  expect(screen.getByText('Hecho por ti · SI III · 0 tarjetas')).toBeTruthy();
  expect(screen.getByText('Privado: solo tú lo ves')).toBeTruthy();
  expect(button('Agregar a mis mazos')).toBeNull();
});

it('a deck that is not on the phone needs a connection, and Reintentar loads it', async () => {
  client.detail.mockRejectedValueOnce(offline());
  await show(5);
  expect(screen.getByText(DETAIL_TEXTS.notDownloaded)).toBeTruthy();
  await press('Reintentar');
  expect(screen.getByText('Normalización')).toBeTruthy();
});

it.each([
  ['DECK_NOT_FOUND', 404, DETAIL_TEXTS.gone],
  ['DECK_HIDDEN', 409, DETAIL_TEXTS.hidden],
])('%s: a clear message instead of an error, without asking over and over', async (code, status, text) => {
  client.detail.mockRejectedValue(new ApiError(status, code, 'No encontramos ese mazo.'));
  await show(1);
  expect(screen.getByLabelText(`Este mazo ya no está disponible. ${text}`)).toBeTruthy();
  expect(button('Copiar')).toBeNull();
  expect(client.detail).toHaveBeenCalledTimes(1);
});

it('Copiar: a retry after a lost answer, even after closing the app, repeats the same clientId', async () => {
  client.copy.mockRejectedValueOnce(offline());
  const view = await show(5);
  await press('Copiar');
  await press('Crear copia');
  expect(screen.getByText(DETAIL_TEXTS.copyOffline)).toBeTruthy();
  await view.unmount();
  // It is in the database, not in memory, and it is not another change to send.
  expect(fixture.all("SELECT table_name, record_id FROM pending_change")).toEqual([
    { table_name: 'deck', record_id: client.copy.mock.calls[0][1] },
  ]);

  // The copy was made, but its name did not arrive: it is not done yet.
  client.rename.mockRejectedValueOnce(offline());
  await show(5);
  await press('Copiar');
  await press('Crear copia');
  expect(screen.getByText(DETAIL_TEXTS.copyOffline)).toBeTruthy();
  await press('Crear copia');
  expect(client.rename.mock.calls).toEqual([[40, 'Copia de Normalización'], [40, 'Copia de Normalización']]);
  expect(sent).toEqual([]);
  expect(fixture.all('SELECT * FROM pending_change')).toEqual([]);
  const clientIds = client.copy.mock.calls.map(([, clientId]) => clientId);
  expect(clientIds[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(clientIds).toEqual([clientIds[0], clientIds[0], clientIds[0]]);
  expect(screen.getByText('Creamos «Copia de Normalización». Es privada: solo tú la ves.')).toBeTruthy();
  expect(button('Copiar')).toBeNull();
  await press('Abrir mi copia');
  expect(onOpenDeck).toHaveBeenCalledWith(40);
});

it('Copiar explains what it is for before doing it, and can be cancelled', async () => {
  await show(5);
  await press('Copiar');
  expect(screen.getByText(/^Sirve para cambiar sus tarjetas a tu manera sin tocar el original\. Se llamará «Copia de Normalización»/)).toBeTruthy();
  expect(screen.getByText(/^Las tarjetas de la copia se repasan aparte/)).toBeTruthy();
  await press('Cancelar');
  expect(client.copy).not.toHaveBeenCalled();
  expect(copyName('x'.repeat(99))).toHaveLength(100);
  expect(copyName(`${'x'.repeat(90)}🧬`)).toBe(`Copia de ${'x'.repeat(90)}`);
});

it('the answers wait for the diagnostic of a deck that is studied, and for its cards', async () => {
  diagnosticPending = true;
  const view = await show(1);
  expect(screen.getByText('Podrás ver las respuestas cuando respondas la diagnóstica.')).toBeTruthy();
  expect(screen.getByText('¿Qué exige 3FN?')).toBeTruthy();
  expect(button('¿Qué exige 3FN?')).toBeNull();
  expect(screen.queryByText(/Reportar/)).toBeNull();
  await view.unmount();

  // Being added, nobody knows yet whether it has one.
  diagnosticPending = false;
  await show(5);
  online = false;
  await press('Agregar a mis mazos');
  expect(screen.getByText('Podrás ver las respuestas cuando se descargue el mazo.')).toBeTruthy();
  expect(button('¿Qué exige 3FN?')).toBeNull();
});

it('the personal exam date is saved, changed and removed without connection, and sent later', async () => {
  const deck = { userId: STUDENT, deckId: 1 };
  const inList = async () => (await readDeckLists(fixture.db, { userId: STUDENT, institutionId: 1, role: 'student' })).assigned[0].daysToExam;
  online = false;
  client.detail.mockRejectedValue(offline());
  await saveExamDate(fixture.db, deck, inDays(5));
  await show(1);
  expect(screen.getByText(/Fecha del profesor: .* Se usa la tuya, porque es la más cercana\./)).toBeTruthy();
  expect(await inList()).toBe(5);
  await saveExamDate(fixture.db, deck, inDays(9));
  expect(await inList()).toBe(9);

  await settle(() => fireEvent.press(screen.getByRole('link', { name: 'Quitar mi fecha' })));
  expect(screen.getByText(/Es la que se usa\. Puedes poner otra para ti\./)).toBeTruthy();
  expect(await inList()).toBe(20);

  online = true;
  await settle(() => syncAfterChange({ db: fixture.db, api: syncApi, call: (fn) => fn('tok'), userId: STUDENT, device: 'Web' }));
  expect(sent.map((c) => [c.op, c.payload.exam_date])).toEqual([
    ['insert', undefined],
    ['update', inDays(5)],
    ['update', inDays(9)],
    // Nothing is left: if the teacher unassigns the deck, it does not stay in Mis mazos.
    ['delete', undefined],
  ]);
  expect(fixture.all('SELECT * FROM deck_subscription')).toEqual([]);
});

it('two taps on Quitar mi fecha do not leave a subscription', async () => {
  online = false;
  await saveExamDate(fixture.db, { userId: STUDENT, deckId: 1 }, inDays(5));
  await show(1);
  const link = screen.getByRole('link', { name: 'Quitar mi fecha' });
  await settle(() => {
    fireEvent.press(link);
    fireEvent.press(link);
  });
  expect(fixture.all('SELECT * FROM deck_subscription')).toEqual([]);
  expect(fixture.all('SELECT operation FROM pending_change ORDER BY change_id').at(-1)).toEqual({ operation: 'delete' });
});

it.each([
  ['it was assigned', '2026-10-01T08:00:00', '2026-09-15T08:00:00', '2026-10-10T08:00:00'],
  ['the person joined the section that already had it', '2026-10-10T08:00:00', '2026-10-20T08:00:00', '2026-10-01T08:00:00'],
])('removing the date of a deck added before %s keeps it added', async (_case, addedAt, joinedAt, assignedAt) => {
  fixture.raw.exec(`PRAGMA foreign_keys = OFF;
    UPDATE enrollment SET enrolled_at = '${joinedAt}' WHERE student_id = 3;
    UPDATE deck_assignment SET assigned_at = '${assignedAt}' WHERE deck_id = 1;
    INSERT INTO deck_subscription (student_id, deck_id, subscribed_at, exam_date) VALUES (3, 1, '${addedAt}', '${inDays(5)}');
    PRAGMA foreign_keys = ON;`);
  await saveExamDate(fixture.db, { userId: STUDENT, deckId: 1 }, null);
  expect(fixture.all('SELECT deck_id, exam_date FROM deck_subscription')).toEqual([{ deck_id: 1, exam_date: null }]);
});

it('a date that could not be saved goes back to the saved one, with the reason', async () => {
  await saveExamDate(fixture.db, { userId: STUDENT, deckId: 1 }, inDays(5));
  await show(1);
  fixture.raw.exec("UPDATE institution SET status = 'suspended' WHERE institution_id = 1");
  const field = () => screen.getByLabelText(/^Mi fecha de examen/);
  const saved = field().props.accessibilityLabel;
  await settle(() => fireEvent.press(field()));
  await settle(() => mockPickDate({ type: 'set' }, new Date(Date.now() + 9 * 86_400_000)));
  expect(screen.getByText(READ_ONLY_MESSAGE)).toBeTruthy();
  expect(field().props.accessibilityLabel).toBe(saved);
});

it('deleting an own deck asks first, says why it could not be done and finishes when it is done', async () => {
  client.detail.mockImplementation(async (id: number) => detail(id, { isOwn: true }));
  await show(6);
  await press('Eliminar');
  await press('Conservar mazo');
  expect(client.delete).not.toHaveBeenCalled();

  const assigned = 'Este mazo está asignado a una sección: no puede eliminarse hasta que el profesor quite la asignación.';
  client.delete.mockRejectedValueOnce(new ApiError(409, 'DECK_ASSIGNED', assigned)).mockRejectedValueOnce(offline());
  await press('Eliminar');
  await press('Eliminar mazo');
  expect(screen.getByText(assigned)).toBeTruthy();
  await press('Eliminar mazo');
  expect(screen.getByText(DETAIL_TEXTS.deleteOffline)).toBeTruthy();
  expect(onDeleted).not.toHaveBeenCalled();

  // The previous try did arrive.
  client.delete.mockRejectedValueOnce(new ApiError(404, 'DECK_NOT_FOUND', 'No encontramos ese mazo entre los tuyos.'));
  await press('Eliminar mazo');
  expect(onDeleted).toHaveBeenCalledTimes(1);
});

it('only the author can edit or delete, and without connection it says what they need', async () => {
  const view = await show(5);
  expect(button('Editar')).toBeNull();
  expect(button('Eliminar')).toBeNull();
  await view.unmount();
  client.detail.mockRejectedValue(offline());
  await show(6);
  expect(button('Editar')).toBeTruthy();
  expect(screen.getByText('Para editarlo o eliminarlo necesitas conexión a internet.')).toBeTruthy();
});

it('an own deck hidden by an administrator, opened without connection, says so', async () => {
  fixture.raw.exec('UPDATE deck SET is_hidden = 1 WHERE deck_id = 6');
  client.detail.mockRejectedValue(offline());
  await show(6);
  expect(screen.getByLabelText(`Este mazo ya no está disponible. ${DETAIL_TEXTS.hidden}`)).toBeTruthy();
});

it.each([
  [{ mine: null, teacher: null, next: null }, 'Activa el modo examen para este mazo.'],
  [{ mine: '2027-01-10', teacher: null, next: '2027-01-10' }, 'El modo examen usa esta fecha.'],
  [{ mine: '2026-01-10', teacher: null, next: null }, 'Tu fecha ya pasó. Cámbiala o quítala.'],
  [{ mine: '2027-01-20', teacher: '2027-01-10', next: '2027-01-10' }, 'Fecha del profesor: 10/01/2027. Es la que se usa, porque es la más cercana.'],
  [{ mine: '2026-01-10', teacher: '2027-01-10', next: '2027-01-10' }, 'Fecha del profesor: 10/01/2027. Es la que se usa, porque la tuya ya pasó.'],
  [{ mine: '2027-01-10', teacher: '2027-01-10', next: '2027-01-10' }, 'Fecha del profesor: 10/01/2027. Coincide con la tuya.'],
])('which exam date is in use: %j', (exam, text) => {
  expect(examNote(exam)).toBe(text);
});

it('offers to report the open card of someone else’s deck; the author corrects their own', async () => {
  const other = { cardId: 91, type: 'basic', front: '¿Y 2FN?', back: 'Sin dependencias parciales.' };
  client.detail.mockResolvedValue(detail(5, { preview: [...detail(5).preview, other] }));
  const view = await show(5);
  expect(screen.queryByText(/Reportar/)).toBeNull();
  await press('¿Y 2FN?');
  expect(screen.getByText('Reportar 91')).toBeTruthy();
  await press('¿Qué exige 3FN?');
  expect(screen.queryByText('Reportar 91')).toBeNull();
  expect(screen.getByText('Reportar 90')).toBeTruthy();
  await view.unmount();
  client.detail.mockImplementation(async (id: number) => detail(id, { isOwn: true }));
  await show(6);
  await press('¿Qué exige 3FN?');
  expect(screen.getByText('Sin dependencias transitivas.')).toBeTruthy();
  expect(screen.queryByText('Reportar 90')).toBeNull();
});

it('Practicar ahora: the whole deck or one unit, also locked and without connection; a deck that is not studied has to be added', async () => {
  online = false;
  client.detail.mockRejectedValue(offline());
  fixture.raw.exec(`INSERT INTO unit (unit_id, subject_id, number, name) VALUES (11, 1, 1, 'Entidades'), (12, 1, 2, 'Relaciones');
    INSERT INTO card (card_id, deck_id, unit_id, front, back) VALUES (11, 1, 11, 'a', 'b'), (12, 1, 12, 'c', 'd');`);
  const view = await show(1);
  await press('Practicar ahora');
  expect(screen.getByText('La práctica no cambia tus próximos repasos, tu racha ni tu progreso.')).toBeTruthy();
  await press('Todo el mazo. 3 tarjetas');
  await press('Practicar ahora');
  await press('1 · Entidades. 1 tarjeta');
  await press('Practicar ahora');
  await press('2 · Relaciones. 1 tarjeta. Bloqueada en el repaso de hoy, pero puedes practicarla.');
  await press('Practicar ahora');
  await press('Sin unidad. 1 tarjeta');
  expect(onPractice.mock.calls).toEqual([['all'], [11], [12], ['none']]);
  await view.unmount();

  // Without cards there is nothing to practice.
  const empty = await show(6);
  expect(button('Practicar ahora')).toBeNull();
  await empty.unmount();

  client.detail.mockImplementation(async (id: number) => detail(id));
  await show(5);
  expect(button('Practicar ahora')).toBeNull();
  expect(screen.getByText('Para practicarlo, agrégalo a tus mazos.')).toBeTruthy();
});

it('a deck with a single unit is practiced at once', async () => {
  client.detail.mockRejectedValue(offline());
  await show(1);
  await press('Practicar ahora');
  expect(onPractice.mock.calls).toEqual([['all']]);
});

describe('a personal deck', () => {
  beforeEach(() =>
    fixture.raw.exec(`INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (7, ${STUDENT}, NULL, 'Inglés');
      INSERT INTO card (card_id, deck_id, front, back) VALUES (70, 7, 'house', 'casa')`),
  );

  it('is shown whole from the phone, without asking the server, and is practised, corrected and deleted, but neither copied nor reported', async () => {
    await show(7);
    expect(client.detail).not.toHaveBeenCalled();
    expect(screen.getByText('Hecho por ti · Mazo propio · 1 tarjeta')).toBeTruthy();
    expect(screen.getByText(/Tu profesor no ve este mazo; sí ve cuánto repasas en total\./)).toBeTruthy();
    expect(screen.queryByText('Unidades')).toBeNull();
    expect(button('Copiar')).toBeNull();
    expect(button('Editar')).toBeTruthy();
    await press('house');
    expect(screen.queryByText('Reportar 70')).toBeNull();
    await press('Practicar ahora');
    expect(onPractice).toHaveBeenCalledWith('all');

    await press('Eliminar');
    expect(screen.getByText('Dejará de aparecer en tus mazos. No se puede deshacer.')).toBeTruthy();
    // The download after deleting it no longer brings it.
    await press('Eliminar mazo');
    expect(client.delete).toHaveBeenCalledWith(7, true);
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(new RegExp(DETAIL_TEXTS.personalGone))).toBeNull();
  });

  it('deleted from another phone, it says so with the next download', async () => {
    await show(7);
    await settle(() => syncAfterChange({ db: fixture.db, api: syncApi, call: (fn) => fn('tok'), userId: STUDENT, device: 'Web' }));
    expect(screen.getByLabelText(`Este mazo ya no está disponible. ${DETAIL_TEXTS.personalGone}`)).toBeTruthy();
  });
});
