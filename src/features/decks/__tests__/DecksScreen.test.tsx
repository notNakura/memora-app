import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Loaded } from '../../teacher/parts';
import type { DeckLists, DeckRole, DeckSummary } from '../deckList';
import { DecksScreen } from '../DecksScreen';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const deck = (over: Partial<DeckSummary> = {}): DeckSummary => ({
  deckId: 1,
  name: 'Modelo Entidad-Relación',
  subjectName: 'Sistemas de Información III',
  authorName: null,
  isOwn: false,
  cardCount: 42,
  daysToExam: 12,
  isEndorsed: false,
  mastery: 78,
  lockedUnits: [],
  ...over,
});
const ready = (lists: Partial<DeckLists>): Loaded<DeckLists> => ({ status: 'ready', data: { assigned: [], mine: [], ...lists } });

async function show(role: DeckRole, state: Loaded<DeckLists>) {
  const handlers = { onRetry: jest.fn(), onJoinSection: jest.fn(), onOpenDeck: jest.fn(), onNewDeck: jest.fn() };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <DecksScreen role={role} state={state} onRetry={handlers.onRetry} loadCatalog={jest.fn()} onOpenDeck={handlers.onOpenDeck} onNewDeck={handlers.onNewDeck} onJoinSection={role === 'student' ? handlers.onJoinSection : undefined} />
    </SafeAreaProvider>,
  );
  return handlers;
}

describe('Mazos (17)', () => {
  it('student: subject, cards, exam, endorsement and mastery with its bar, read as one sentence', async () => {
    await show('student', ready({ assigned: [deck({ isEndorsed: true }), deck({ deckId: 2, name: 'Nuevo', cardCount: 1, daysToExam: null, mastery: null })] }));
    expect(screen.getByText('Sistemas de Información III · 42 tarjetas · Examen en 12 días')).toBeTruthy();
    expect(screen.getByText('Avalado por el profesor')).toBeTruthy();
    expect(screen.getByText('78 %')).toBeTruthy();
    expect(screen.getAllByTestId('mastery-fill')[0]).toHaveStyle({ width: '78%' });
    expect(
      screen.getByLabelText('Modelo Entidad-Relación. Sistemas de Información III. 42 tarjetas. Examen en 12 días. Avalado por el profesor. Dominio: 78 %'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Nuevo. Sistemas de Información III. 1 tarjeta. Dominio: sin datos todavía')).toBeTruthy();
  });

  it('author and the next locked unit; the own decks are recognised without a name', async () => {
    const lockedUnits = [{ unitId: 12, number: 2, previous: 1 }, { unitId: 13, number: 3, previous: 2 }];
    await show('student', ready({
      assigned: [
        deck({ authorName: 'Carla Rojas', lockedUnits }),
        deck({ deckId: 2, name: 'Avalado', authorName: 'Carla Rojas', isEndorsed: true }),
        deck({ deckId: 3, name: 'Propio', isOwn: true }),
        deck({ deckId: 4, name: 'Sin nombre' }),
      ],
    }));
    expect(screen.getByText('Hecho por Carla Rojas')).toBeTruthy();
    expect(screen.getByText('Unidad 2 bloqueada hasta dominar la Unidad 1')).toBeTruthy();
    expect(screen.queryByText(/Unidad 3 bloqueada/)).toBeNull();
    expect(screen.getByText('Avalado por el profesor · hecho por Carla Rojas')).toBeTruthy();
    expect(screen.getByLabelText(/^Propio\..* Hecho por ti\./)).toBeTruthy();
    expect(screen.getByLabelText(/^Sin nombre\./).props.accessibilityLabel).not.toMatch(/hecho por/i);
  });

  it('teacher: no mastery of their own and no "Unirme a una sección"', async () => {
    await show('teacher', ready({ assigned: [deck({ mastery: null })] }));
    expect(screen.getByLabelText('Modelo Entidad-Relación. Sistemas de Información III. 42 tarjetas. Examen en 12 días')).toBeTruthy();
    expect(screen.queryByTestId('mastery-fill')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unirme a una sección con código' })).toBeNull();
  });

  it.each([
    [0, 'Examen hoy'],
    [1, 'Examen mañana'],
    [2, 'Examen en 2 días'],
  ])('%i days to the exam: %s', async (daysToExam, text) => {
    await show('student', ready({ assigned: [deck({ daysToExam })] }));
    expect(screen.getByText(`Sistemas de Información III · 42 tarjetas · ${text}`)).toBeTruthy();
  });

  it('Míos shows the own decks; only Asignados offers to join a section', async () => {
    const { onJoinSection, onOpenDeck } = await show('student', ready({ mine: [deck({ name: 'Resumen propio' })] }));
    expect(screen.getByText('Aún no tienes mazos asignados')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme a una sección con código' }));
    expect(onJoinSection).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('tab', { name: 'Míos' }));
    expect(screen.queryByRole('button', { name: 'Unirme a una sección con código' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^Resumen propio\./ }));
    expect(onOpenDeck).toHaveBeenCalledWith(1);
  });

  it('each empty tab explains itself, for the teacher too', async () => {
    await show('teacher', ready({}));
    expect(screen.getByText('Tus secciones aún no tienen mazos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Míos' }));
    expect(screen.getByText('Aún no tienes mazos propios')).toBeTruthy();
  });

  it('a failed read offers Reintentar', async () => {
    const { onRetry } = await show('teacher', { status: 'error', message: 'No pudimos leer tus mazos.' });
    await fireEvent.press(screen.getByText('REINTENTAR'));
    expect(onRetry).toHaveBeenCalled();
  });
});
