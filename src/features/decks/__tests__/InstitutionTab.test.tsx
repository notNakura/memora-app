import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { CatalogDeck, CatalogPage } from '../../../services/api/decks';
import { InstitutionTab } from '../InstitutionTab';
import { CATALOG_OFFLINE, SEARCH_DELAY_MS, type LoadCatalog } from '../useCatalog';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const deck = (deckId: number, over: Partial<CatalogDeck> = {}): CatalogDeck => ({
  deckId,
  name: `Mazo ${deckId}`,
  description: null,
  visibility: 'institution',
  subject: { subjectId: 1, name: 'SI III' },
  authorName: 'Carla Rojas',
  isOwn: false,
  cardCount: 24,
  isEndorsed: false,
  ...over,
});
const page = (decks: CatalogDeck[], nextBefore: number | null = null): CatalogPage => ({ decks, nextBefore });
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const onOpenDeck = jest.fn();
const wait = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
async function show(load: LoadCatalog) {
  await render(<InstitutionTab load={load} onOpenDeck={onOpenDeck} />);
  await wait();
}
const search = (text: string) => fireEvent.changeText(screen.getByLabelText('Buscar mazos'), text);

it('author, subject, cards and endorsement of each deck, and the next page after the last one', async () => {
  const load = jest.fn<Promise<CatalogPage>, Parameters<LoadCatalog>>()
    .mockResolvedValueOnce(page([deck(9, { isEndorsed: true }), deck(8, { authorName: null }), deck(7, { isOwn: true, authorName: null })], 7))
    .mockResolvedValueOnce(page([deck(3)]));
  await show(load);
  expect(screen.getByLabelText('Mazo 9. SI III. 24 tarjetas. Avalado por el profesor. Hecho por Carla Rojas')).toBeTruthy();
  expect(screen.getByLabelText('Mazo 8. SI III. 24 tarjetas')).toBeTruthy();
  expect(screen.getByLabelText('Mazo 7. SI III. 24 tarjetas. Hecho por ti')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: /^Mazo 8\./ }));
  expect(onOpenDeck).toHaveBeenCalledWith(8);
  await fireEvent.press(screen.getByRole('button', { name: 'Cargar más mazos' }));
  await wait();
  expect(load.mock.calls).toEqual([[{ q: '', before: null }], [{ q: '', before: 7 }]]);
  expect(screen.getByText('Mazo 9')).toBeTruthy();
  expect(screen.getByText('Mazo 3')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cargar más mazos' })).toBeNull();
});

it('searches once the typing stops, ignores the answer of an older search and says when nothing matches', async () => {
  const answers: Record<string, (p: CatalogPage) => void> = {};
  const load = jest.fn<Promise<CatalogPage>, Parameters<LoadCatalog>>(({ q }) => new Promise((resolve) => (answers[q] = resolve)));
  await show(load);
  await search('nor');
  await wait(SEARCH_DELAY_MS - 1);
  await search(' norma ');
  await wait(SEARCH_DELAY_MS);
  expect(load.mock.calls.map(([query]) => query.q)).toEqual(['', 'norma']);

  await act(async () => answers['norma'](page([])));
  await act(async () => answers[''](page([deck(1)])));
  expect(screen.getByText('No encontramos mazos')).toBeTruthy();
  expect(screen.queryByText('Mazo 1')).toBeNull();
});

it('erasing what was typed before it was searched loads the list again instead of waiting forever', async () => {
  const load = jest.fn<Promise<CatalogPage>, Parameters<LoadCatalog>>().mockResolvedValue(page([deck(1)]));
  await show(load);
  await search('x');
  await search('');
  await wait(SEARCH_DELAY_MS);
  expect(screen.getByText('Mazo 1')).toBeTruthy();
});

it('without connection explains it and retries; a server error is not blamed on the connection', async () => {
  const load = jest.fn<Promise<CatalogPage>, Parameters<LoadCatalog>>()
    .mockRejectedValueOnce(offline())
    .mockResolvedValueOnce(page([deck(5)], 5))
    .mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Ocurrió un error inesperado. Intenta de nuevo.'))
    .mockResolvedValueOnce(page([deck(2)]));
  await show(load);
  expect(screen.getByText(CATALOG_OFFLINE)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await wait();
  await fireEvent.press(screen.getByRole('button', { name: 'Cargar más mazos' }));
  await wait();
  // The decks already loaded stay, and the retry asks for the page that failed.
  expect(screen.getByText('Mazo 5')).toBeTruthy();
  expect(screen.getByText('Ocurrió un error inesperado. Intenta de nuevo.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  await wait();
  expect(load).toHaveBeenLastCalledWith({ q: '', before: 5 });
  expect(screen.getByText('Mazo 2')).toBeTruthy();
});
