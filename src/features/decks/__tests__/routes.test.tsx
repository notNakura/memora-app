/**
 * @jest-environment node
 */
// Mazos (17) connected to the session, the router and the real local schema; only the server is fake.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { CatalogDeck } from '../../../services/api/decks';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';

const STUDENT = 3;
let mockFixture: Awaited<ReturnType<typeof openNodeDb>>;
const mockPush = jest.fn();
let mockFocus: () => void;
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockFixture.db }));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const listeners = new Set<() => void>();
  mockFocus = () => listeners.forEach((effect) => effect());
  return {
    useRouter: () => ({ push: mockPush }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        effect();
        listeners.add(effect);
        return () => void listeners.delete(effect);
      }, [effect]),
  };
});
jest.mock('../../shell/useActiveShell', () => ({ useActiveShell: () => 'student' }));
jest.mock('../../auth/session', () => ({
  useSession: () => ({
    user: { id: 3, memberships: [{ institutionId: 1, role: 'student', status: 'active' }] },
    activeInstitutionId: 1,
    withAccess: (fn: (token: string) => unknown) => fn('tok'),
  }),
}));

import { DecksRoute } from '../routes';

const settle = (work: () => unknown = () => undefined) =>
  act(async () => {
    work();
    // The catalog is asked in a timer.
    await new Promise((r) => setTimeout(r, 10));
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  });
const tap = (name: RegExp) => settle(() => fireEvent.press(screen.getByRole('button', { name })));

beforeEach(async () => {
  mockFixture = await openNodeDb();
  seedTwoInstitutions(mockFixture.raw);
  mockFixture.raw.exec(`PRAGMA foreign_keys = OFF;
    INSERT INTO deck (deck_id, author_id, subject_id, name, is_hidden) VALUES (6, ${STUDENT}, 1, 'Mis apuntes', 0), (7, ${STUDENT}, 1, 'Ocultado', 1);
    PRAGMA foreign_keys = ON;`);
  mockPush.mockClear();
});
const show = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <DecksRoute role="student" />
    </SafeAreaProvider>,
  );
  await settle();
};

it('a double tap on a deck opens its detail once, and it opens again after coming back', async () => {
  await show();
  await settle(() => fireEvent.press(screen.getByRole('tab', { name: 'Míos' })));
  await tap(/^Mis apuntes\./);
  await tap(/^Mis apuntes\./);
  expect(mockPush.mock.calls).toEqual([['/deck/6']]);
  await settle(mockFocus);
  await tap(/^Mis apuntes\./);
  expect(mockPush).toHaveBeenCalledTimes(2);
});

it('Institución leaves out the own decks an administrator hid, which the server still lists to their author', async () => {
  const deck = (deckId: number, name: string): CatalogDeck => ({
    deckId, name, description: null, visibility: 'institution', subject: { subjectId: 1, name: 'SI III' },
    authorName: null, isOwn: true, cardCount: 2, isEndorsed: false,
  });
  const server = jest.spyOn(globalThis, 'fetch').mockImplementation(
    async () => new Response(JSON.stringify({ decks: [deck(7, 'Ocultado'), deck(6, 'Mis apuntes')], nextBefore: null })),
  );
  await show();
  await settle(() => fireEvent.press(screen.getByRole('tab', { name: 'Institución' })));
  // The catalog answers when it can: a fixed wait is not enough on a busy machine.
  expect(await screen.findByRole('button', { name: /^Mis apuntes\./ }, { timeout: 4000 })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Ocultado\./ })).toBeNull();
  server.mockRestore();
});
