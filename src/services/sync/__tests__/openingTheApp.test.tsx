// An attempt whose time ran out with the application closed, over the real SQLite schema: only the session and the network are doubles.
import { act, render } from '@testing-library/react-native';
import { addAssessment, seedSection } from '../../../features/assessments/__fixtures__/assessments';
import { ApiError } from '../../api/client';
import type { PullResponse, PushRequest } from '../../api/sync';
import { openNodeDb, seedTwoInstitutions } from '../__fixtures__/nodeDb';

let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
const mockPush = jest.fn();
const mockPull = jest.fn();
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../../api/sync', () => ({ syncApi: { push: (_token: string, body: unknown) => mockPush(body), pull: () => mockPull() } }));
const mockCall = (fn: (token: string) => unknown) => fn('t');
jest.mock('../../../features/auth/session', () => ({ useSession: () => ({ user: { id: 3 }, withAccess: mockCall }) }));

import { SyncRunner } from '../SyncRunner';

let node: Awaited<ReturnType<typeof openNodeDb>>;
beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-12-20T16:00:00.000Z'), doNotFake: ['nextTick', 'queueMicrotask'] });
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  seedSection(node.raw);
  addAssessment(node.raw, 1, { totalMin: 10 });
  node.raw.exec("INSERT INTO attempt (attempt_id, assessment_id, student_id, started_at, started_here) VALUES ('mine', 1, 3, '2026-12-20T15:00:00.000Z', 1)");
  mockPush.mockReset().mockImplementation(async (body: PushRequest) => ({ results: body.changes.map((c) => ({ id: c.id, status: 'applied' })), conflicts: 0 }));
  mockPull.mockReset().mockResolvedValue({ cursor: 'c', tables: {} });
});
afterEach(() => jest.useRealTimers());

const open = async () => {
  const view = await render(<SyncRunner />);
  await act(async () => {
    for (let i = 0; i < 400; i++) await Promise.resolve();
  });
  await view.unmount();
};
const finishedAt = () => node.all('SELECT finished_at FROM attempt')[0].finished_at;

it('ends when the application opens, in any screen, and its end is sent', async () => {
  await open();
  expect(finishedAt()).toBe('2026-12-20T15:10:00.000Z');
  expect(mockPush.mock.calls.flatMap(([body]) => (body as PushRequest).changes.map((c) => c.payload))).toEqual([{ attempt_id: 'mine', finished_at: '2026-12-20T15:10:00.000Z' }]);
  expect(node.all('SELECT * FROM pending_change')).toEqual([]);
});

it('ends also without a connection', async () => {
  mockPull.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
  mockPush.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
  await open();
  expect(finishedAt()).toBe('2026-12-20T15:10:00.000Z');
  expect(node.all('SELECT operation FROM pending_change')).toEqual([{ operation: 'update' }]);
});

it('goes on when the download brings more time from the teacher', async () => {
  const tables: PullResponse['tables'] = {
    assessment_exception: [{ assessment_id: 1, student_id: 3, granted_by: 2, extra_time_sec: 7200, new_closes_at: null, reason: 'x' }],
  };
  mockPull.mockResolvedValue({ cursor: 'c', tables });
  await open();
  expect(finishedAt()).toBeNull();
});
