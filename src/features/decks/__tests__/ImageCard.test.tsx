/**
 * @jest-environment node
 */
// Image cards in Nuevo mazo and Editar mazo (19), with the real local schema and real files; the camera, the server and
// the router are fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import { phoneCamera, picker, resetCamera } from '../../../services/cardImages/__fixtures__/phoneCamera';
import { allFiles, emptyPhone } from '../../../services/cardImages/__fixtures__/phoneFiles';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

jest.setTimeout(20_000);

let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
let mockParams: { draft?: string; deckId?: string };
const mockRouter = { canGoBack: () => true, back: jest.fn(), dismissTo: jest.fn() };
const mockSync = jest.fn();
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
jest.mock('expo-image-picker', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneCamera').picker);
jest.mock('expo-image-manipulator', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneCamera').manipulator);
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({ randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID() }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: jest.fn(),
}));
jest.mock('../../../services/sync/requestSync', () => ({ requestSync: () => mockSync() }));
jest.mock('../useDeckScope', () => ({ useDeckScope: () => ({ userId: 3, institutionId: 1, role: 'student' }) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 3 }, withAccess: (fn: (token: string) => unknown) => fn('tok') }) }));

import { decksApi } from '../../../services/api/decks';
import { imagesApi } from '../../../services/api/images';
import { PHOTO_GONE } from '../../../services/cardImages/photos';
import { PHOTO_TEXTS } from '../../../services/cardImages/pickPhoto';
import { listDrafts } from '../../../services/sync/deckDrafts';
import { syncNow } from '../../../services/sync/syncNow';
import { NO_PHOTO, NO_ZONES } from '../deckForm';
import { EditDeckRoute, NewDeckRoute } from '../formRoutes';
import { IMAGE_FIELD_TEXTS } from '../ImageFields';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(button(name)));
const write = (label: string, text: string) => settle(() => fireEvent.changeText(screen.getByLabelText(label), text));
/** The photo is on the screen, upright. */
const load = () => {
  const [image] = screen.container.queryAll((node) => node.type === 'Image');
  return settle(() => fireEvent(image, 'load', { nativeEvent: { source: { width: 900, height: 1200 } } }));
};

const LUIS = { userId: 3, institutionId: 1 };
let online: boolean;
const pull = async () => {
  if (!online) throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
  return { cursor: 'c', tables: {} };
};
const sync = () => syncNow({ db: mockFixture.db, api: { push: jest.fn(), pull }, call: (fn) => fn('tok'), userId: 3, device: 'Web' });

let create: jest.SpyInstance;
let update: jest.SpyInstance;
let upload: jest.SpyInstance;
let background: () => Promise<void>;
beforeEach(async () => {
  emptyPhone();
  resetCamera();
  const listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as never);
  background = () => settle(() => listen.mock.calls.at(-1)![1]('background'));
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO section (section_id, subject_id, term_id, teacher_id, name, join_code) VALUES (1, 1, 1, 2, 'Sección 1', 'AAAAAA');
    INSERT INTO enrollment (section_id, student_id, status) VALUES (1, 3, 'active');
    INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (6, 3, 1, 'Mis apuntes');
    INSERT INTO card (card_id, deck_id, type, front, back, image_id, image_zones) VALUES
      (63, 6, 'image_occlusion', 'Mapa', 'Norte', 'old', '[{"x":0.1,"y":0.1,"text":"Norte","width":0.2,"height":0.2}]');
    PRAGMA foreign_keys = ON;`);
  jest.clearAllMocks();
  mockParams = {};
  online = true;
  mockSync.mockImplementation(sync);
  create = jest.spyOn(decksApi, 'create').mockResolvedValue({ deck: { deckId: 40 } });
  update = jest.spyOn(decksApi, 'update').mockResolvedValue({ deck: { deckId: 6 } });
  upload = jest.spyOn(imagesApi, 'upload').mockResolvedValue({ image: { imageId: 'new' } });
  jest.spyOn(imagesApi, 'download').mockResolvedValue({ bytes: new Uint8Array([1]), type: 'image/jpeg' });
});
const show = async (route = <NewDeckRoute />) => {
  const view = await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>{route}</SafeAreaProvider>,
  );
  await settle();
  return view;
};
const newImageCard = async () => {
  await write('Nombre del mazo', 'Biología');
  await press('Escribir tarjetas');
  await settle(() => fireEvent.press(screen.getByRole('tab', { name: 'Imagen' })));
};
const zone = (text: string, x = 0.35, y = 0.1) => ({ x, y, width: 0.3, height: 0.12, text });

it('creates a card with a photo and its zones without dragging anything, and publishes it', async () => {
  await show();
  await newImageCard();
  await press('Guardar tarjeta');
  expect(screen.getByText(NO_PHOTO)).toBeTruthy();
  await write('Pregunta', 'Partes de la célula');
  await press('Elegir de la galería');
  await load();
  await press('Guardar tarjeta');
  expect(screen.getByText(NO_ZONES)).toBeTruthy();

  await press('Agregar zona');
  await write('Qué hay en la zona 1', 'Núcleo ');
  await press('Mover a la derecha la zona 1');
  await press('Hacer menos alta la zona 1');
  expect(screen.getByText('A 37 % del borde izquierdo y a 10 % del borde de arriba. Mide 30 % de ancho y 10 % de alto.')).toBeTruthy();
  await press('Agregar zona');
  await press('Agregar zona');
  await write('Qué hay en la zona 3', 'Membrana');
  await press('Guardar tarjeta');
  expect(screen.getByText('Escribe qué hay en la zona 2.')).toBeTruthy();
  await settle(() => fireEvent.press(screen.getByRole('radio', { name: 'Zona 2: sin texto' })));
  await press('Quitar la zona 2');
  await press('Guardar tarjeta');

  await press('Publicar mazo');
  expect(upload).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][2].cards).toEqual([
    { type: 'image_occlusion', unitId: null, front: 'Partes de la célula', imageId: 'new', zones: [{ ...zone('Núcleo', 0.37), height: 0.1 }, zone('Membrana', 0.35, 0.4)] },
  ]);
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=published/));
});

it('a zone is dragged, and its corner changes its size, always inside the photo', async () => {
  await show();
  await newImageCard();
  await press('Elegir de la galería');
  await load();
  await press('Agregar zona');
  const frame = screen.getByLabelText('Tu foto, con 1 zona marcada');
  await settle(() => fireEvent(frame, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } } }));
  const drag = async (index: number, dx: number, dy: number) => {
    const target = () => screen.getByLabelText('Tu foto, con 1 zona marcada').queryAll((node) => Boolean(node.props.onResponderMove))[index];
    const touch = (x: number, y: number, at: number) => ({
      nativeEvent: { touches: [{}] },
      touchHistory: {
        indexOfSingleActiveTouch: 0, mostRecentTimeStamp: at, numberActiveTouches: 1,
        touchBank: [{ touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 1, currentPageX: x, currentPageY: y, currentTimeStamp: at, previousPageX: 0, previousPageY: 0, previousTimeStamp: 1 }],
      },
    });
    await settle(() => fireEvent(target(), 'responderGrant', touch(0, 0, 1)));
    await settle(() => fireEvent(target(), 'responderMove', touch(dx, dy, 2)));
    await settle(() => fireEvent(target(), 'responderRelease', touch(dx, dy, 2)));
  };
  await drag(0, 30, 40);
  expect(screen.getByText(/^A 45 % del borde izquierdo y a 20 % del borde de arriba/)).toBeTruthy();
  await drag(1, 30, 9999);
  expect(screen.getByText(/Mide 40 % de ancho y 80 % de alto\.$/)).toBeTruthy();
});

it('without a connection the draft keeps the photo and the zones, also if the phone closes the application', async () => {
  online = false;
  const first = await show();
  await newImageCard();
  await write('Pregunta', 'Partes');
  await press('Elegir de la galería');
  await load();
  await press('Agregar zona');
  await write('Qué hay en la zona 1', 'Núcleo');
  await background();
  await first.unmount();

  const [saved] = await listDrafts(mockFixture.db, LUIS);
  expect(saved).toMatchObject({ status: 'draft', cardCount: 1 });
  mockParams = { draft: saved.draftId };
  const second = await show();
  await press(/^Tarjeta 1\. Imagen con zonas tapadas/);
  await load();
  expect(screen.getByLabelText('Qué hay en la zona 1').props.value).toBe('Núcleo');
  await press('Guardar tarjeta');
  await press('Publicar mazo');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith(expect.stringMatching(/saved=queued/));
  await second.unmount();
  online = true;
  await settle(sync);
  expect(create.mock.calls[0][2].cards).toMatchObject([{ front: 'Partes', imageId: 'new', zones: [zone('Núcleo')] }]);
});

it('without permission for the camera nothing written is lost, and it opens the settings of the phone', async () => {
  phoneCamera.allowed = false;
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await show();
  await newImageCard();
  await write('Pregunta', 'Partes');
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  await press('Tomar una foto');
  expect(screen.getByText(PHOTO_TEXTS.cameraDenied)).toBeTruthy();
  await press('Abrir ajustes del teléfono');
  expect(openSettings).toHaveBeenCalled();
  expect(screen.getByLabelText('Pregunta').props.value).toBe('Partes');
  await press('Elegir de la galería');
  expect(screen.queryByText(PHOTO_TEXTS.cameraDenied)).toBeNull();
  expect(button('Agregar zona')).toBeTruthy();
});

it('a photo that is no longer on the phone is said in its card, with the zones kept', async () => {
  await show();
  await newImageCard();
  await write('Pregunta', 'Partes');
  await press('Elegir de la galería');
  await load();
  await press('Agregar zona');
  await write('Qué hay en la zona 1', 'Núcleo');
  await press('Guardar tarjeta');
  emptyPhone();
  await press('Publicar mazo');
  expect(create).not.toHaveBeenCalled();
  await press('Corregir la tarjeta 1');
  expect(screen.getAllByText(PHOTO_GONE).length).toBeGreaterThan(0);
  await press('Elegir otra foto');
  await load();
  expect(screen.getByText(IMAGE_FIELD_TEXTS.zonesKept)).toBeTruthy();
  await press('Guardar tarjeta');
  await press('Publicar mazo');
  expect(create.mock.calls[0][2].cards).toMatchObject([{ imageId: 'new', zones: [zone('Núcleo')] }]);
});

describe('in a published deck', () => {
  beforeEach(() => {
    mockParams = { deckId: '6' };
  });
  const open = async () => {
    await show(<EditDeckRoute />);
    await press(/^Tarjeta 1\./);
    await load();
  };
  const saved = { cardId: 63, type: 'image_occlusion', unitId: null, front: 'Mapa' };
  const north = { x: 0.1, y: 0.1, width: 0.2, height: 0.2, text: 'Norte' };

  it('corrects a zone without sending the photo again, and changes nothing that was not touched', async () => {
    await open();
    await press('Guardar tarjeta');
    await press('Guardar cambios');
    expect(update).not.toHaveBeenCalled();
    await press(/^Tarjeta 1\./);
    await load();
    await write('Qué hay en la zona 1', 'Sur');
    await press('Guardar tarjeta');
    await press('Guardar cambios');
    expect(upload).not.toHaveBeenCalled();
    expect(update.mock.calls[0][3]).toEqual({ cards: [{ ...saved, imageId: 'old', zones: [{ ...north, text: 'Sur' }] }] });
  });

  it('changes the photo; when the server no longer has it, it is sent again', async () => {
    await open();
    await press('Elegir otra foto');
    await load();
    await press('Guardar tarjeta');
    update.mockRejectedValueOnce(new ApiError(400, 'VALIDATION', 'x', { 'cards.0.imageId': 'Tarjeta 1: no encontramos su imagen: súbela de nuevo.' }));
    upload.mockResolvedValueOnce({ image: { imageId: 'expired' } });
    await press('Guardar cambios');
    expect(update.mock.calls.map(([, , , patch]) => patch.cards)).toEqual([
      [{ ...saved, imageId: 'expired', zones: [north] }],
      [{ ...saved, imageId: 'new', zones: [north] }],
    ]);
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('a retry after a lost answer does not add again the new image card that did arrive', async () => {
    await show(<EditDeckRoute />);
    await press('Escribir tarjetas');
    await settle(() => fireEvent.press(screen.getByRole('tab', { name: 'Imagen' })));
    await write('Pregunta', 'Partes');
    await press('Elegir de la galería');
    await load();
    await press('Agregar zona');
    await write('Qué hay en la zona 1', 'Núcleo');
    await press('Guardar tarjeta');
    update.mockImplementationOnce(async () => {
      mockFixture.raw.exec(`PRAGMA foreign_keys = OFF; INSERT INTO card (card_id, deck_id, type, front, back, image_id, image_zones)
        VALUES (64, 6, 'image_occlusion', 'Partes', 'Núcleo', 'new', '${JSON.stringify([zone('Núcleo')])}'); PRAGMA foreign_keys = ON;`);
      throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
    });
    await press('Guardar cambios');
    await press('Guardar cambios');
    expect(update).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

it('leaves no copies in the cache of the phone', async () => {
  await show();
  await newImageCard();
  await press('Elegir de la galería');
  expect(allFiles()).toEqual([expect.stringMatching(/^document\/card-drafts\/3\/.+\.jpg$/)]);
});
