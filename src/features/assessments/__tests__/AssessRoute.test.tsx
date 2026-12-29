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

import { countToday, readPending } from '../pendingWork';
import { AssessRoute } from '../routes';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const fromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

it('tells what the server rejected of an attempt: some answers or its end', async () => {
  const node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  addAssessment(node.raw, 1, { title: 'Unidad 1', opensAt: fromNow(-1), closesAt: fromNow(3), totalMin: null });
  addAssessment(node.raw, 2, { title: 'Unidad 2', opensAt: fromNow(-1), closesAt: fromNow(3) });
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, finished_at, started_here)
      VALUES ('going', 1, 3, '${fromNow(-0.1)}', NULL, 1), ('ended', 2, 3, '${fromNow(-0.2)}', '${fromNow(-0.1)}', 1);
    INSERT INTO pending_change (table_name, record_id, operation, payload_json, rejected_reason, user_id) VALUES
      ('answer', 'going:101', 'insert', '{}', 'No válida.', 3), ('answer', 'ended:201', 'insert', '{}', 'No válida.', 3),
      ('answer', 'ended:202', 'insert', '{}', 'No válida.', 3), ('attempt', 'ended', 'update', '{"finished_at":"x"}', 'No encontrado.', 3),
      ('answer', 'ended:203', 'insert', '{}', 'De otra cuenta.', 4)`);
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AssessRoute />
    </SafeAreaProvider>,
  );
  expect(await screen.findByText('No se aceptó 1 de tus respuestas: cuenta como fallada. No válida.')).toBeTruthy();
  expect(
    screen.getByText(
      'No se aceptaron 2 de tus respuestas: cuentan como falladas. No se aceptó el cierre de tu intento, así que no se calificó. Avisa a tu profesor. No válida. No encontrado.',
    ),
  ).toBeTruthy();
  await screen.unmount();
});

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
  expect(screen.getByText('3 preguntas · 25 minutos · meta: 80 % de aciertos')).toBeTruthy();
  expect(screen.getByText('La fecha o el tiempo están ajustados para ti.')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Cerradas' })).toBeTruthy();
  expect(screen.queryByText(/^No tienes evaluaciones/)).toBeNull();
});

it('separates what can be done today, which the number of the tab counts, from what cannot', async () => {
  const node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  addAssessment(node.raw, 1, { title: 'Abierta', opensAt: fromNow(-1), closesAt: fromNow(3) });
  addAssessment(node.raw, 2, { title: 'Futura', opensAt: fromNow(1), closesAt: fromNow(3) });
  addAssessment(node.raw, 3, { title: 'De otro teléfono', opensAt: fromNow(-1), closesAt: fromNow(3) });
  node.raw.exec(`INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at) VALUES ('other', 3, 3, '${fromNow(-0.1)}')`);
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AssessRoute />
    </SafeAreaProvider>,
  );
  await screen.findByRole('header', { name: 'Para hacer hoy' });
  const headers = () => screen.getAllByRole('header').map((header) => header.props.children);
  expect(headers()).toEqual(['Evaluar', 'Para hacer hoy', 'Abierta', 'Más adelante o en otro teléfono', 'De otro teléfono', 'Futura']);
  const { pending } = await readPending(mockDb, { userId: 3, institutionId: 1, now: new Date() });
  expect(countToday(pending)).toBe(1);

  node.raw.exec("UPDATE institution SET status = 'suspended'");
  await act(async () => mockFocus());
  expect(headers().slice(1, 2)).toEqual(['Pendientes']);
  await screen.unmount();
});
