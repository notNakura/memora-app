import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Loaded } from '../../teacher/parts';
import type { DeckRole, DeckSummary } from '../deckList';
import type { MyDecks } from '../useDeckLists';
import { DecksScreen } from '../DecksScreen';
import { MASTERY_HELP } from '../masteryText';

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
  inReview: 0,
  learning: 0,
  lockedUnits: [],
  ...over,
});
const ready = (lists: Partial<MyDecks>): Loaded<MyDecks> => ({ status: 'ready', data: { assigned: [], mine: [], drafts: [], ...lists } });

async function show(role: DeckRole, state: Loaded<MyDecks>) {
  const handlers = { onRetry: jest.fn(), onJoinSection: jest.fn(), onOpenDeck: jest.fn(), onNewDeck: jest.fn(), onOpenDraft: jest.fn(), onDeleteDraft: jest.fn(), onReports: jest.fn() };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <DecksScreen role={role} state={state} loadCatalog={jest.fn()} {...handlers} onJoinSection={role === 'student' ? handlers.onJoinSection : undefined} />
    </SafeAreaProvider>,
  );
  return handlers;
}

describe('Mazos (17)', () => {
  it('student: subject, cards, exam, endorsement and mastery with its bar, read as one sentence', async () => {
    await show('student', ready({ assigned: [deck({ isEndorsed: true, mastery: 0, inReview: 12, learning: 3 }), deck({ deckId: 2, name: 'Nuevo', cardCount: 1, daysToExam: null, mastery: null })] }));
    expect(screen.getByText('Sistemas de Información III · 42 tarjetas · Examen en 12 días')).toBeTruthy();
    expect(screen.getByText('Avalado por el profesor')).toBeTruthy();
    expect(screen.getByText('0 % dominado · 12 en repaso · 3 aprendiendo')).toBeTruthy();
    expect(screen.getByText('Aún sin repasar')).toBeTruthy();
    expect(screen.getByText(MASTERY_HELP)).toBeTruthy();
    expect(screen.getAllByTestId('mastery-fill')[0]).toHaveStyle({ width: '0%' });
    expect(
      screen.getByLabelText('Modelo Entidad-Relación. Sistemas de Información III. 42 tarjetas. Examen en 12 días. Avalado por el profesor. 0 % dominado · 12 en repaso · 3 aprendiendo'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Nuevo. Sistemas de Información III. 1 tarjeta. Aún sin repasar')).toBeTruthy();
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
    expect(screen.queryByText(MASTERY_HELP)).toBeNull();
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

  it('Mis mazos shows the own decks; only Asignados offers to join a section', async () => {
    const { onJoinSection, onOpenDeck } = await show('student', ready({ mine: [deck({ name: 'Resumen propio' })] }));
    expect(screen.getByText('Aún no tienes mazos asignados')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme a una sección con código' }));
    expect(onJoinSection).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.queryByRole('button', { name: 'Unirme a una sección con código' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^Resumen propio\./ }));
    expect(onOpenDeck).toHaveBeenCalledWith(1);
  });

  it('Mis mazos shows first the decks not published yet, with their state and what can be done', async () => {
    const draft = { subjectName: null, isPersonal: false, cardCount: 2, reason: null, isPrivate: false };
    const { onOpenDraft, onDeleteDraft } = await show('student', ready({
      drafts: [
        { ...draft, draftId: 'a', name: '', status: 'draft' },
        { ...draft, draftId: 'b', name: 'Redes', status: 'queued' },
        { ...draft, draftId: 'c', name: 'Costos', status: 'sent', isPrivate: true },
        { ...draft, draftId: 'd', name: 'Álgebra', status: 'rejected', reason: 'La materia ya no existe.' },
      ],
    }));
    expect(screen.queryByText('Redes')).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.getByText('Borrador. Se publicará solo cuando haya conexión.')).toBeTruthy();
    expect(screen.getByText('Enviado. Falta confirmar si se guardó; lo sabremos cuando haya conexión.')).toBeTruthy();
    expect(screen.getByText('No se publicó. La materia ya no existe.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continuar Costos' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar Mazo sin nombre' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Álgebra' }));
    expect(onOpenDraft.mock.calls).toEqual([['a'], ['d']]);

    await fireEvent.press(screen.getByRole('button', { name: 'Eliminar el borrador Redes' }));
    expect(onDeleteDraft).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Eliminar borrador' }));
    expect(onDeleteDraft).toHaveBeenCalledWith('b');
  });

  it('only an author has reports to attend, in Mis mazos', async () => {
    const { onReports } = await show('student', ready({ assigned: [deck()], mine: [deck({ deckId: 2, isOwn: true })] }));
    expect(screen.queryByRole('button', { name: 'Reportes de mis tarjetas' })).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reportes de mis tarjetas' }));
    expect(onReports).toHaveBeenCalledTimes(1);
    await screen.unmount();
    await show('student', ready({ mine: [deck()] }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.queryByRole('button', { name: 'Reportes de mis tarjetas' })).toBeNull();
  });

  it('the notice of a deck waiting to be published goes away once it is published', async () => {
    const saved = { saved: 'queued', notice: 'Se publicará solo.', at: '1' } as const;
    const screenWith = (lists: Partial<MyDecks>) => (
      <SafeAreaProvider initialMetrics={metrics}>
        <DecksScreen role="student" state={ready(lists)} saved={saved} loadCatalog={jest.fn()} onRetry={jest.fn()} onOpenDeck={jest.fn()} onNewDeck={jest.fn()} onOpenDraft={jest.fn()} onDeleteDraft={jest.fn()} onReports={jest.fn()} />
      </SafeAreaProvider>
    );
    const view = await render(screenWith({ drafts: [{ draftId: 'a', name: 'Redes', subjectName: null, isPersonal: false, cardCount: 1, reason: null, isPrivate: false, status: 'queued' }] }));
    expect(screen.getByText('Se publicará solo.')).toBeTruthy();
    await view.rerender(screenWith({ mine: [deck({ name: 'Redes' })] }));
    expect(screen.queryByText('Se publicará solo.')).toBeNull();
  });

  it('each empty tab explains itself, for the teacher too', async () => {
    await show('teacher', ready({}));
    expect(screen.getByText('Tus secciones aún no tienen mazos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.getByText('Aún no tienes mazos')).toBeTruthy();
  });

  it('Mis mazos of a student without a section offers to make one only for them, with the way to join in view', async () => {
    const { onJoinSection, onNewDeck } = await show('student', ready({ inSection: false }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.getByText(/No necesitas una sección/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer mi primer mazo' }));
    expect(onNewDeck).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Unirme a una sección con código' }));
    expect(onJoinSection).toHaveBeenCalled();
  });

  it('a personal deck says so in the place of the subject, and has no reports', async () => {
    await show('student', ready({ mine: [deck({ isOwn: true, subjectName: null })] }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Mis mazos' }));
    expect(screen.getByRole('button', { name: /Mazo propio/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reportes de mis tarjetas' })).toBeNull();
  });

  it('a failed read offers Reintentar', async () => {
    const { onRetry } = await show('teacher', { status: 'error', message: 'No pudimos leer tus mazos.' });
    await fireEvent.press(screen.getByText('REINTENTAR'));
    expect(onRetry).toHaveBeenCalled();
  });
});
