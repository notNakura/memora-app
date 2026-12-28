// Mazos por avalar and the review of one deck (CU-07): what the teacher reads.
import { fireEvent, screen } from '@testing-library/react-native';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { TeacherApi } from '../../../services/api/teacher';
import { EndorsementsScreen } from '../EndorsementsScreen';
import { ReviewDeckScreen } from '../ReviewDeckScreen';
import { bindTeacherApi } from '../teacherClient';
import { fakeClient, pendingDeck, renderWithSafeArea, teacherCard } from '../__fixtures__/teacherFixtures';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);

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

  it('explains that the deck no longer waits, also when it stops being visible while it loads', async () => {
    await renderDeck({ pendingEndorsements: jest.fn(async () => []) });
    expect(screen.getByText('Este mazo ya no espera tu aval')).toBeTruthy();
    await screen.unmount();
    const notFound = new ApiError(404, 'DECK_NOT_FOUND', 'No encontramos ese mazo.');
    await renderWithSafeArea(
      <ReviewDeckScreen client={fakeClient({ deckCards: jest.fn().mockRejectedValue(notFound) })} sectionId={1} deckId={8} onBack={jest.fn()} />,
    );
    expect(await screen.findByText('Este mazo ya no espera tu aval')).toBeTruthy();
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
