// Reportes y tarjetas problemáticas (29): only the router, the session and the server are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import { type ProblemCard, type ReportedCard, type Reports, reportsApi as api } from '../../../services/api/reports';

const mockRouter = { canGoBack: () => true, back: jest.fn(), push: jest.fn(), replace: jest.fn() };
let mockParams: { card?: string };
let mockFocus: () => void;
jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const listeners = new Map<object, void | (() => void)>();
  mockFocus = () => [...listeners.keys()].forEach((effect) => ((listeners.get(effect) as undefined | (() => void))?.(), listeners.set(effect, (effect as () => void)())));
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        listeners.set(effect, effect());
        return () => void listeners.delete(effect);
      }, [effect]),
  };
});
jest.mock('../../decks/useDeckScope', () => ({ useDeckScope: () => ({ userId: 3, institutionId: 1, role: 'student' }) }));
jest.mock('../../auth/session', () => ({ useSession: () => ({ withAccess: (fn: (token: string) => unknown) => fn('tok') }) }));

import { OFFLINE, ReportsRoute } from '../reportsRoute';
import { REPORTS_TEXTS } from '../ReportsScreen';

const base = { type: 'basic', back: 'b', version: 1, updatedAt: '2026-12-01T10:00:00', deck: { deckId: 6, name: 'Modelo ER' }, isOwn: true };
const reported = (over: Partial<ReportedCard> = {}): ReportedCard => ({
  ...base, cardId: 10, front: '¿Qué es una clave?', reporterCount: 1, lastReportId: 12, canDismiss: true,
  reports: [{ reason: 'missing_answer', description: 'También "clave principal".', reportedAt: '2026-12-26', daysAgo: 2 }],
  ...over,
});
const inappropriate = { reason: 'inappropriate', description: null, reportedAt: '2026-12-27', daysAgo: 1 } as const;
const problem = (over: Partial<ProblemCard> = {}): ProblemCard => ({ ...base, cardId: 20, front: '¿Qué es 3FN?', studentCount: 2, ...over });

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const press = (name: string | RegExp) => settle(() => fireEvent.press(screen.getByRole('button', { name })));
const write = (text: string) => settle(() => fireEvent.changeText(screen.getByLabelText('Respuesta (opcional)'), text));

let list: jest.SpyInstance;
let dismiss: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  list = jest.spyOn(api, 'list');
  dismiss = jest.spyOn(api, 'dismiss').mockResolvedValue(undefined);
});
const show = async (reports: ReportedCard[], problemCards: ProblemCard[] = []) => {
  list.mockResolvedValue({ reports, problemCards } satisfies Reports);
  await open();
};
const open = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ReportsRoute />
    </SafeAreaProvider>,
  );
  await settle();
};

it('the author reads each report, opens the card to correct it once, and coming back asks for the list again', async () => {
  await show([reported({ reporterCount: 2, version: 3 }), reported({ cardId: 11, front: 'Otra', reports: [{ ...inappropriate, reason: 'confusing' }] })]);
  expect(screen.getByText('Falta una respuesta válida · hace 2 días')).toBeTruthy();
  expect(screen.getByText('«También "clave principal".»')).toBeTruthy();
  expect(screen.getByText('Modelo ER · 2 personas la reportaron · Última edición: 1 dic')).toBeTruthy();
  await press('La pregunta es confusa · ayer. Otra');
  expect(button(/^Falta una respuesta válida/)).toBeTruthy();
  await settle(() => {
    fireEvent.press(button('Corregir tarjeta')!);
    fireEvent.press(button('Corregir tarjeta')!);
  });
  expect(mockRouter.push.mock.calls).toEqual([['/deck/6/edit?card=11']]);
  list.mockResolvedValue({ reports: [], problemCards: [] });
  await settle(mockFocus);
  expect(screen.getByText('No hay reportes por atender')).toBeTruthy();
});

it('dismisses with an answer, once with a double tap; a lost answer keeps what was written to try again', async () => {
  await show([reported()]);
  await press('Descartar');
  await write('  Está bien así. ');
  dismiss.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'sin red'));
  await settle(() => {
    fireEvent.press(button('Descartar reporte')!);
    fireEvent.press(button('Descartar reporte')!);
  });
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  expect(screen.getByLabelText('Respuesta (opcional)').props.value).toBe('  Está bien así. ');
  // It leaves the list even if the list cannot be loaded again.
  list.mockRejectedValue(new ApiError(0, 'NETWORK', 'sin red'));
  await press('Descartar reporte');
  expect(dismiss.mock.calls[1]).toEqual(['tok', 1, 10, { lastReportId: 12, response: 'Está bien así.' }]);
  expect(screen.getByText(/^Descartaste el reporte/)).toBeTruthy();
  expect(screen.getByText('No hay reportes por atender')).toBeTruthy();
});

it('without an answer it sends none; what another phone already attended is told and the list is loaded again', async () => {
  await show([reported()]);
  await press('Descartar');
  dismiss.mockRejectedValue(new ApiError(404, 'REPORT_NOT_FOUND', 'No encontramos ese reporte.'));
  list.mockResolvedValue({ reports: [], problemCards: [] });
  await press('Descartar reporte');
  expect(dismiss.mock.calls[0][3]).toEqual({ lastReportId: 12 });
  expect(screen.getByText('No encontramos ese reporte.')).toBeTruthy();
  expect(button('Descartar reporte')).toBeNull();
  expect(screen.getByText('No hay reportes por atender')).toBeTruthy();
});

it('inappropriate content belongs to the administrator: it cannot be dismissed, and stays when the others are', async () => {
  await show([reported({ reports: [inappropriate, ...reported().reports] })]);
  expect(screen.getByText(new RegExp(REPORTS_TEXTS.inappropriate))).toBeTruthy();
  await press('Descartar');
  list.mockRejectedValue(new ApiError(0, 'NETWORK', 'sin red'));
  await press('Descartar reporte');
  expect(screen.getByText('Contenido inapropiado · ayer')).toBeTruthy();
  expect(screen.queryByText(/^Falta una respuesta/)).toBeNull();
  expect(button('Descartar')).toBeNull();
  expect(button('Corregir tarjeta')).toBeTruthy();
});

it('a teacher who is not the author only reads', async () => {
  await show([reported({ isOwn: false, canDismiss: false })], [problem({ isOwn: false })]);
  expect(screen.getByText(REPORTS_TEXTS.onlyAuthor)).toBeTruthy();
  await settle(() => fireEvent.press(screen.getByRole('tab', { name: 'Problemáticas (1)' })));
  expect(screen.getByText('2 estudiantes la han fallado 8 veces o más')).toBeTruthy();
  expect(button('Corregir tarjeta')).toBeNull();
  expect(button('Descartar')).toBeNull();
});

it('a notice opens its card, in its tab; one already attended is told', async () => {
  mockParams = { card: '20' };
  await show([reported()], [problem({ cardId: 21, front: 'Otra' }), problem()]);
  // First and open: further down nobody would see it.
  expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Volver', 'Corregir tarjeta', '2 estudiantes la han fallado 8 veces o más. Otra']);
  await press('Corregir tarjeta');
  expect(mockRouter.push).toHaveBeenCalledWith('/deck/6/edit?card=20');
  await screen.unmount();
  mockParams = { card: '99' };
  await show([reported()]);
  expect(screen.getByText(REPORTS_TEXTS.noLonger)).toBeTruthy();
});

it('without connection it says so and can be tried again', async () => {
  list.mockRejectedValue(new ApiError(0, 'NETWORK', 'sin red'));
  await open();
  expect(screen.getByText(OFFLINE)).toBeTruthy();
  list.mockResolvedValue({ reports: [reported()], problemCards: [] });
  await press('Reintentar');
  expect(button('Descartar')).toBeTruthy();
});
