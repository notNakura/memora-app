// Mazos por avalar and the review of one deck (CU-07): what the teacher reads and what happens with each answer.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { TeacherApi } from '../../../services/api/teacher';
import { registerSyncRunner } from '../../../services/sync/requestSync';
import { IMAGE_TEXTS } from '../../cardImages/useCardImage';
import { EndorsementsScreen } from '../EndorsementsScreen';
import { REVIEW_TEXTS, ReviewDeckScreen } from '../ReviewDeckScreen';
import { bindTeacherApi } from '../teacherClient';
import { fakeClient, pendingDeck, renderWithSafeArea, teacherCard } from '../__fixtures__/teacherFixtures';

const mockCall = jest.fn();
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: { id: 2 }, withAccess: mockCall }) }));
jest.mock('expo-file-system', () => jest.requireActual('../../../services/cardImages/__fixtures__/phoneFiles'));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
const notPending = () => new ApiError(409, 'ENDORSEMENT_NOT_PENDING', 'Este mazo ya no espera tu aval. Actualiza la lista.');
const sync = jest.fn(async () => undefined);
let unregister: () => void;
beforeEach(() => {
  sync.mockClear();
  unregister = registerSyncRunner(sync);
});
afterEach(() => unregister());

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

const endorse = async () => {
  await press('Avalar');
  await press('Sí, avalar mazo');
};

describe('Mazos por avalar', () => {
  const renderList = async (client = fakeClient()) => {
    const onOpenDeck = jest.fn();
    await renderWithSafeArea(<EndorsementsScreen client={client} sectionId={1} onBack={jest.fn()} onOpenDeck={onOpenDeck} />);
    return onOpenDeck;
  };

  it('lists author, subject and number of cards, and opens the deck', async () => {
    const client = fakeClient({
      pendingEndorsements: jest.fn(async () => [pendingDeck(8), pendingDeck(9, { name: 'Claves', authorName: null, isEndorsed: true, cardCount: 1 })]),
    });
    const onOpenDeck = await renderList(client);
    expect(await screen.findByText('SI3 · Sección 1')).toBeTruthy();
    expect(client.pendingEndorsements).toHaveBeenCalledWith(1);
    // The endorsement of another teacher is not this one's.
    expect(screen.getByLabelText('Claves. Sistemas de Información III. 1 tarjeta. Hecho por una persona que no muestra su nombre')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Normalización. Sistemas de Información III. 2 tarjetas. Hecho por Carla Rojas'));
    expect(onOpenDeck).toHaveBeenCalledWith(8);
  });

  it('says when there is none, and shows the reason of an error', async () => {
    await renderList(fakeClient({ pendingEndorsements: jest.fn(async () => []) }));
    expect(await screen.findByText('No hay mazos por avalar')).toBeTruthy();
    await screen.unmount();
    await renderList(fakeClient({ pendingEndorsements: jest.fn().mockRejectedValue(offline()) }));
    expect(await screen.findByText(NETWORK_ERROR_MESSAGE)).toBeTruthy();
  });
});

describe('Revisar mazo', () => {
  const renderDeck = async (over: Parameters<typeof fakeClient>[0] = {}) => {
    const client = fakeClient(over);
    await renderWithSafeArea(<ReviewDeckScreen client={client} sectionId={1} deckId={8} onBack={jest.fn()} />);
    await screen.findByRole('header', { name: over.pendingEndorsements ? 'Revisar mazo' : 'Normalización' });
    return client;
  };

  it('shows each kind of card with its answer', async () => {
    await renderDeck({
      deckCards: jest.fn(async () => [
        teacherCard(1, { options: [{ optionId: 1, text: '3FN', isCorrect: true }, { optionId: 2, text: '2FN', isCorrect: false }] }),
        teacherCard(2, { type: 'ordering', unit: null, back: 'Leer|Repasar' }),
      ]),
    });
    expect(screen.getByText('Tarjeta 1 de 2 · Unidad 3 · Normalización')).toBeTruthy();
    expect(screen.getByText('Respuesta 1')).toBeTruthy();
    expect(screen.getByText('3FN (correcta)')).toBeTruthy();
    expect(screen.getByText('2FN')).toBeTruthy();
    expect(screen.getByText('Tarjeta 2 de 2 · Sin unidad')).toBeTruthy();
    expect(screen.getByText('2. Repasar')).toBeTruthy();
  });

  it('shows the image of a card with what its zones cover, and lets try again when it could not be downloaded', async () => {
    const zones = [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2, text: 'Núcleo' }];
    mockCall.mockRejectedValueOnce(offline()).mockResolvedValue({ bytes: new Uint8Array([1]), type: 'image/png' });
    await renderDeck({ deckCards: jest.fn(async () => [teacherCard(1, { type: 'image_occlusion', back: 'Núcleo', imageId: 'img', zones })]) });
    expect(await screen.findByText(IMAGE_TEXTS.offline)).toBeTruthy();
    expect(screen.getByLabelText('Zona 1: Núcleo')).toBeTruthy();
    // Without the way out of the review: here nothing is rated.
    expect(screen.queryByRole('button', { name: 'Dejarla para después' })).toBeNull();
    await press('Reintentar la descarga de la imagen');
    expect(await screen.findByRole('image', { name: 'Imagen con 1 zona destapada' })).toBeTruthy();
  });

  it('asks before endorsing, and can go back', async () => {
    const client = await renderDeck();
    await press('Avalar');
    expect(screen.getByText('La sección verá «Normalización» como avalado por ti.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Avalar' })).toBeTruthy();
    expect(client.decideEndorsement).not.toHaveBeenCalled();
  });

  it('endorses once with a double tap', async () => {
    const client = await renderDeck();
    await press('Avalar');
    const button = screen.getByRole('button', { name: 'Sí, avalar mazo' });
    await act(async () => {
      button.props.onClick();
      button.props.onClick();
    });
    expect(await screen.findByText('Avalaste «Normalización»')).toBeTruthy();
    expect(client.decideEndorsement.mock.calls).toEqual([[1, 8, 'approve', null]]);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('does not endorse cards the teacher has not read', async () => {
    const deckCards = jest.fn().mockResolvedValueOnce([teacherCard(1)]).mockResolvedValue([teacherCard(1, { back: 'Otra' })]);
    const client = await renderDeck({ deckCards });
    await endorse();
    expect(await screen.findByText(REVIEW_TEXTS.changed)).toBeTruthy();
    expect(screen.getByText('Otra')).toBeTruthy();
    expect(client.decideEndorsement).not.toHaveBeenCalled();
    await endorse();
    expect(client.decideEndorsement).toHaveBeenCalledTimes(1);
  });

  it('needs a comment to reject, and keeps it when sending fails', async () => {
    const decideEndorsement = jest.fn().mockRejectedValueOnce(offline()).mockResolvedValue(undefined);
    await renderDeck({ decideEndorsement });
    await press('Rechazar');
    await press('Rechazar mazo');
    expect(screen.getByText(REVIEW_TEXTS.commentMissing)).toBeTruthy();
    expect(decideEndorsement).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Comentario para el autor'), ' Falta la 3FN ');
    await press('Rechazar mazo');
    expect(await screen.findByText(REVIEW_TEXTS.offline)).toBeTruthy();
    expect(screen.getByLabelText('Comentario para el autor').props.value).toBe(' Falta la 3FN ');
    await press('Rechazar mazo');
    expect(await screen.findByText('Rechazaste «Normalización»')).toBeTruthy();
    expect(decideEndorsement).toHaveBeenLastCalledWith(1, 8, 'reject', 'Falta la 3FN');
  });

  it('explains that somebody else decided, or that the lost answer was a yes', async () => {
    await renderDeck({ decideEndorsement: jest.fn().mockRejectedValue(notPending()) });
    await endorse();
    expect(await screen.findByText(REVIEW_TEXTS.gone)).toBeTruthy();
    expect(sync).toHaveBeenCalled();
    await screen.unmount();

    await renderDeck({ decideEndorsement: jest.fn().mockRejectedValueOnce(offline()).mockRejectedValue(notPending()) });
    await endorse();
    await endorse();
    expect(await screen.findByText(REVIEW_TEXTS.maybeSent)).toBeTruthy();
  });

  it('shows the reason of the server, and a deck that is no longer in the list', async () => {
    const invalid = new ApiError(400, 'VALIDATION', 'Revisa los datos marcados.', { comment: 'El comentario no es válido.' });
    await renderDeck({ decideEndorsement: jest.fn().mockRejectedValue(invalid) });
    await endorse();
    expect(await screen.findByText('El comentario no es válido.')).toBeTruthy();
    await screen.unmount();
    await renderDeck({ pendingEndorsements: jest.fn(async () => []) });
    expect(screen.getByText('Este mazo ya no espera tu aval')).toBeTruthy();
  });
});

it('the client reads every page of the cards', async () => {
  const deckCards = jest
    .fn()
    .mockResolvedValueOnce({ cards: [teacherCard(1)], nextAfter: 1 })
    .mockResolvedValueOnce({ cards: [teacherCard(2)], nextAfter: null });
  const client = bindTeacherApi((call) => call('tok'), 7, { deckCards } as unknown as TeacherApi);
  expect((await client.deckCards(8)).map((c) => c.cardId)).toEqual([1, 2]);
  expect(deckCards.mock.calls).toEqual([['tok', 7, 8, null], ['tok', 7, 8, 1]]);
});
