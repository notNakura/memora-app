// Evaluar (12) over the real SQLite schema: only the router and the signed-in user are doubles.
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { addAssessment, seedSection } from '../__fixtures__/assessments';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
let mockFocus: () => void = () => undefined;
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({ push: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        mockFocus = effect;
        effect();
      }, [effect]),
  };
});
const mockUser = { id: 3, memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null }] };
jest.mock('../../auth/session', () => ({ useSession: () => ({ user: mockUser, activeInstitutionId: 1 }) }));

import { AssessRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const fromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

it('shows the assessments of the phone without a connection, and reads them again with the focus', async () => {
  const node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AssessRoute />
    </SafeAreaProvider>,
  );
  expect(await screen.findByLabelText(/^No tienes evaluaciones pendientes\./)).toBeTruthy();

  addAssessment(node.raw, 1, { title: 'Unidad 2', opensAt: fromNow(-1), closesAt: fromNow(3) });
  addAssessment(node.raw, 2, { title: 'Unidad 1', opensAt: fromNow(-9), closesAt: fromNow(-2) });
  node.raw.exec("INSERT INTO assessment_exception (assessment_id, student_id, granted_by, extra_time_sec, reason) VALUES (1, 3, 2, 300, 'Reposo')");
  await act(async () => mockFocus());
  expect(await screen.findByRole('header', { name: 'Unidad 2' })).toBeTruthy();
  expect(screen.getByText(/^Pendiente · cierra en 3 días, el /)).toBeTruthy();
  expect(screen.getByText('3 preguntas · 25 minutos · dominio mínimo 80 %')).toBeTruthy();
  expect(screen.getByText('La fecha o el tiempo están ajustados para ti.')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Cerradas' })).toBeTruthy();
  expect(screen.queryByText(/^No tienes evaluaciones/)).toBeNull();
});
