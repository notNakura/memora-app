/**
 * @jest-environment node
 */
// Mazos (17) with the real sync engine and the real local schema: what the person sees while decks arrive.
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';
import type { PullResponse, SyncApi } from '../../../services/api/sync';
import { openNodeDb } from '../../../services/sync/__fixtures__/nodeDb';
import type { SyncDatabase } from '../../../services/sync/database';
import { registerSyncRunner, requestSync } from '../../../services/sync/requestSync';
import { syncAfterChange, syncNow } from '../../../services/sync/syncNow';

let mockDb: SyncDatabase;
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('expo-secure-store', () => ({}));

import { MAX_WAIT_MS, NOT_DOWNLOADED, SERVER_FAILED, useDeckLists } from '../useDeckLists';

const STUDENT = 3;

/** Pull of a student enrolled in a section of institution 1 whose deck is "Modelo ER". */
const inSection: PullResponse['tables'] = {
  institution: [{ institution_id: 1, name: 'UNERG', type: 'university', join_code: 'UNERGK26', status: 'active', created_by: 1 }],
  membership: [{ membership_id: 5, user_id: STUDENT, institution_id: 1, role: 'student', status: 'active' }],
  area: [{ area_id: 1, institution_id: 1, name: 'Sistemas' }],
  academic_term: [{ term_id: 1, institution_id: 1, name: '2026-2', starts_on: '2026-09-01', ends_on: '2027-01-31' }],
  subject: [{ subject_id: 1, area_id: 1, code: 'SI3', name: 'SI III' }],
  section: [{ section_id: 1, subject_id: 1, term_id: 1, teacher_id: 2, name: 'Sección 1', join_code: 'AAAAAA', is_archived: false }],
  enrollment: [{ section_id: 1, student_id: STUDENT, status: 'active' }],
  deck: [{ deck_id: 1, author_id: 2, subject_id: 1, name: 'Modelo ER' }],
  deck_assignment: [{ deck_id: 1, section_id: 1, exam_date: null }],
};
const outside = Object.fromEntries(Object.keys(inSection).map((table) => [table, []]));
const leftSection = { ...inSection, section: [], enrollment: [], deck: [], deck_assignment: [] };

/** Server whose answers the test releases one by one. */
function fakeServer() {
  const waiting: { resolve: (r: PullResponse) => void; reject: (e: Error) => void }[] = [];
  const api: SyncApi = {
    push: jest.fn(async () => ({ results: [], conflicts: 0 })),
    pull: () => new Promise<PullResponse>((resolve, reject) => waiting.push({ resolve, reject })),
  };
  const settle = (work: () => void) =>
    act(async () => {
      work();
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    });
  return {
    api,
    pulls: () => waiting.length,
    answer: (n: number, tables: PullResponse['tables']) => settle(() => waiting[n].resolve({ cursor: `c${n}`, tables })),
    fail: (n: number, error = new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE)) => settle(() => waiting[n].reject(error)),
    settle,
  };
}

let retry: () => Promise<void>;
function Probe() {
  const lists = useDeckLists(STUDENT, 1, 'student');
  retry = lists.retry;
  const { state } = lists;
  if (state.status === 'ready') return <Text>{`mazos: ${state.data.assigned.map((d) => d.name).join(', ')}`}</Text>;
  return <Text>{state.status === 'error' ? state.message : 'cargando'}</Text>;
}

let server: ReturnType<typeof fakeServer>;
let unregister: () => void;
const deps = () => ({ db: mockDb, api: server.api, call: <T,>(fn: (t: string) => Promise<T>) => fn('tok'), userId: STUDENT, device: 'Web' });
/** What SyncRunner does when the signed-in area opens. */
const startSync = () => void syncNow(deps());

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  mockDb = (await openNodeDb()).db;
  server = fakeServer();
  unregister = registerSyncRunner(() => syncAfterChange(deps()));
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
});

const show = async () => {
  await render(<Probe />);
  await server.settle(() => undefined);
};

it('first sign-in: loading until the first sync ends, then the decks', async () => {
  startSync();
  await show();
  expect(screen.getByText('cargando')).toBeTruthy();
  await server.answer(0, inSection);
  expect(screen.getByText('mazos: Modelo ER')).toBeTruthy();
});

it('first sign-in without connection: says so instead of loading forever, and "Reintentar" syncs', async () => {
  startSync();
  await show();
  await server.fail(0);
  expect(screen.getByText(NOT_DOWNLOADED)).toBeTruthy();

  await server.settle(() => void retry());
  expect(screen.getByText('cargando')).toBeTruthy();
  await server.answer(1, inSection);
  expect(screen.getByText('mazos: Modelo ER')).toBeTruthy();
});

it('opened after the first sync already failed: does not wait for an event that already happened', async () => {
  startSync();
  await server.settle(() => undefined);
  await server.fail(0);
  await show();
  expect(screen.getByText(NOT_DOWNLOADED)).toBeTruthy();
});

it('a server failure is not reported as a missing connection', async () => {
  startSync();
  await show();
  await server.fail(0, new ApiError(500, 'INTERNAL', 'Ocurrió un error inesperado.'));
  expect(screen.getByText(SERVER_FAILED)).toBeTruthy();
});

it('a server that never answers stops loading after a while; a late answer still shows the decks', async () => {
  startSync();
  await show();
  await act(() => jest.advanceTimersByTime(MAX_WAIT_MS));
  expect(screen.getByText(NOT_DOWNLOADED)).toBeTruthy();
  await server.answer(0, inSection);
  expect(screen.getByText('mazos: Modelo ER')).toBeTruthy();
});

it('joining while a sync is in progress: that run is too old, so another one brings the decks', async () => {
  startSync();
  await server.settle(() => undefined);
  await server.settle(() => void requestSync());
  expect(server.pulls()).toBe(1);
  await show();

  await server.answer(0, outside); // read before joining
  expect(screen.getByText('cargando')).toBeTruthy();
  expect(server.pulls()).toBe(2);
  await server.answer(1, inSection);
  expect(screen.getByText('mazos: Modelo ER')).toBeTruthy();
});

it('leaving a section takes its decks off; if that sync fails they stay until the next one', async () => {
  startSync();
  await show();
  await server.answer(0, inSection);

  await server.settle(() => void requestSync());
  await server.fail(1);
  expect(screen.getByText('mazos: Modelo ER')).toBeTruthy();

  await server.settle(() => void requestSync());
  await server.answer(2, leftSection);
  expect(screen.getByText('mazos:')).toBeTruthy();
});
