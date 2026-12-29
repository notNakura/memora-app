// Scheduling, cancelling and opening the reminders, over the real SQLite schema and router: the session and the phone are doubles.
import { Slot, Stack, usePathname } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { AppState, Text } from 'react-native';
import type { Membership, User } from '../../../services/api/client';
import { syncNow } from '../../../services/sync';
import { openNodeDb, seedTwoInstitutions } from '../../../services/sync/__fixtures__/nodeDb';
import { useInProgress } from '../../shell/inProgress';
import { ASKABLE, phone } from '../__fixtures__/phone';
import { ReminderRunner } from '../ReminderRunner';

jest.mock('expo-notifications', () => jest.requireActual<typeof import('../__fixtures__/phone')>('../__fixtures__/phone').notificationsDouble);
let mockDb: Awaited<ReturnType<typeof openNodeDb>>['db'];
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-haptics', () => ({}));

type Session = { status: string; user: User | null; ended: object | null };
const member = (institutionId: number, role: Membership['role'] = 'student') => ({ institutionId, institutionName: 'I', role, status: 'active', areaId: null }) as Membership;
const luis = { id: 3, memberships: [member(1), member(2)] } as User;
const ana = { id: 4, memberships: [member(1)] } as User;
const inside = (user: User): Session => ({ status: 'signedIn', user, ended: null });
const outside = (ended: object | null = null): Session => ({ status: 'signedOut', user: null, ended });

const mockSetActive = jest.fn(async () => undefined);
let mockSession: Session;
/** Everyone who uses the session. */
const mockUsers = new Set<() => void>();
const renderUsers = () => mockUsers.forEach((again) => again());
jest.mock('../../auth/session', () => ({
  useSession: () => {
    const { useEffect, useReducer } = jest.requireActual<typeof import('react')>('react');
    const [, again] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      mockUsers.add(again);
      return () => void mockUsers.delete(again);
    }, []);
    return { ...mockSession, activeInstitutionId: 1, activeRole: 'student', signupChoice: null, setActiveInstitution: mockSetActive };
  },
}));

const Page = () => <Text>{usePathname()}</Text>;
const ASSESSMENT = { title: 'Tienes una evaluación en curso', text: 'Puedes seguir después.', stay: 'Seguir en la evaluación', onAsk: jest.fn() };
let mockIsFinished = false;
/** As the real one does (AttemptRoute.test.tsx). */
const AttemptPage = () => {
  useInProgress(mockIsFinished ? null : ASSESSMENT);
  return <Page />;
};
const pages = {
  _layout: () => (
    <>
      <Slot />
      <ReminderRunner />
    </>
  ),
  'access': Page,
  '(app)/_layout': () => <Stack />,
  '(app)/index': Page,
  '(app)/student/index': Page,
  '(app)/review': Page,
  '(app)/practice/[deckId]': Page,
  '(app)/attempt/[attemptId]': AttemptPage,
  '(app)/reinforcement/[attemptId]': Page,
};

let node: Awaited<ReturnType<typeof openNodeDb>>;
let stateListeners: Set<(state: string) => void>;
beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 20, 11), doNotFake: ['nextTick', 'queueMicrotask'] });
  jest.clearAllMocks();
  mockIsFinished = false;
  phone.reset();
  node = await openNodeDb();
  mockDb = node.db;
  seedTwoInstitutions(node.raw);
  node.raw.exec("PRAGMA foreign_keys = OFF; INSERT INTO app_user (user_id, email) VALUES (4, 'ana@gmail.com'); INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 1), (4, 1)");
  stateListeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    stateListeners.add(listener as (state: string) => void);
    return { remove: () => stateListeners.delete(listener as (state: string) => void) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 5000; i++) await Promise.resolve();
  });
const open = async (session: Session, initialUrl = '/student') => {
  mockSession = session;
  const app = await renderRouter(pages, { initialUrl });
  await settle();
  return app;
};
const become = async (session: Session) => {
  mockSession = session;
  await act(async () => renderUsers());
  await settle();
};
const leaveApp = async () => {
  await act(async () => stateListeners.forEach((listener) => listener('background')));
  await settle();
};
const owners = () => [...new Set(phone.list().map((r) => r.content.data.userId))];

it('schedules the next days without asking for the permission, and only touches what changed', async () => {
  await open(inside(luis));
  expect(phone.list()).toHaveLength(14);
  expect(phone.list()[0].trigger).toMatchObject({ type: 'calendar', year: 2026, month: 12, day: 20, hour: 19, minute: 0, repeats: false });
  expect(phone.asked).toBe(0);
  const { changes } = phone;
  await leaveApp();
  expect(phone.changes).toBe(changes);
  // Everything was reviewed: the next one is when a card is due again.
  node.raw.exec(`UPDATE card_state SET status = 'review', stability = 300, difficulty = 5, last_review_at = '${new Date().toISOString()}', due_at = '${new Date(2026, 11, 22).toISOString()}'`);
  await leaveApp();
  expect(phone.list()[0].trigger).toMatchObject({ day: 22 });
  await become(inside({ ...luis, reminderTime: '07:30' } as User));
  expect(phone.list()[0].trigger).toMatchObject({ day: 22, hour: 7, minute: 30 });
  expect(phone.list().every((r) => r.trigger.hour === 7)).toBe(true);
});

it('says nothing about the person or their cards', async () => {
  await open(inside(luis));
  const words = JSON.stringify(phone.list().map(({ content: { title, body } }) => [title, body]));
  expect(words).not.toMatch(/Luis|SI3|UNERG|sistema/i);
});

it('reminds who studies without an institution of their own cards, not a teacher', async () => {
  const alone = { id: 3, emailVerified: true, profileComplete: true, onboardingCompleted: true, memberships: [] } as unknown as User;
  node.raw.exec('DELETE FROM deck_subscription; DELETE FROM membership');
  await open(inside(alone));
  expect(phone.list()).toEqual([]);
  node.raw.exec(`INSERT INTO deck (deck_id, author_id, subject_id, name) VALUES (9, 3, NULL, 'Inglés');
    INSERT INTO card (card_id, deck_id, front, back) VALUES (901, 9, 'house', 'casa');
    INSERT INTO deck_subscription (student_id, deck_id) VALUES (3, 9)`);
  await leaveApp();
  expect(phone.list()).toHaveLength(14);
  await become(inside({ ...alone, memberships: [member(1, 'teacher')] } as User));
  expect(phone.list()).toEqual([]);
});

it('without the permission schedules nothing, and does it as soon as there is one', async () => {
  phone.permission = ASKABLE;
  await open(inside(luis));
  expect(phone.list()).toEqual([]);
  phone.permission = phone.answer;
  await leaveApp();
  expect(phone.list()).toHaveLength(14);
});

it('signing out or turning them off cancels them', async () => {
  await open(inside(luis));
  await become(outside());
  expect(phone.list()).toEqual([]);
  expect(phone.dismissed).toBeGreaterThan(0);
  await become(inside(luis));
  expect(phone.list()).toHaveLength(14);
  await become(inside({ ...luis, notificationsEnabled: false } as User));
  expect(phone.list()).toEqual([]);
});

it('a session that expired, or opening without a connection, keeps them', async () => {
  const app = await open(inside(luis));
  await become(outside({ userId: 3 }));
  expect(phone.list()).toHaveLength(14);
  await app.unmount();
  await open(outside(), '/access');
  expect(phone.list()).toHaveLength(14);
});

it('another account only has its own, even while the ones of the first are being scheduled', async () => {
  await open(inside(luis));
  await become(inside(ana));
  expect(owners()).toEqual([4]);
  mockSession = inside(luis);
  await act(async () => renderUsers());
  await become(inside(ana));
  expect(owners()).toEqual([4]);
  await become(inside({ id: 5, memberships: [member(1, 'teacher')] } as User));
  expect(phone.list()).toEqual([]);
});

it('if the next days cannot be read after changing the account, none of the previous one is left', async () => {
  await open(inside(luis));
  node.raw.exec('ALTER TABLE card_state RENAME TO broken');
  await become(inside(luis));
  await leaveApp();
  expect(owners()).toEqual([3]);
  await become(inside(ana));
  expect(phone.list()).toEqual([]);
  node.raw.exec('ALTER TABLE broken RENAME TO card_state');
  await leaveApp();
  expect(owners()).toEqual([4]);
});

it('during an assessment nothing is calculated after each answer, and it is on leaving', async () => {
  await open(inside(luis));
  const router = jest.requireActual<typeof import('expo-router')>('expo-router').router;
  await act(async () => router.push('/attempt/mine'));
  await settle();
  const reads = jest.spyOn(mockDb, 'getAllAsync');
  const answer = async () => {
    const fail = () => Promise.reject(new Error('sin conexión'));
    await act(async () => void (await syncNow({ db: mockDb, api: { push: fail, pull: fail }, call: (fn) => fn('t'), userId: 3, device: 'Web' })));
    reads.mockClear();
    await settle();
    expect(reads).not.toHaveBeenCalled();
  };
  node.raw.exec('UPDATE app_user SET daily_new_limit = 0');
  await answer();
  await answer();
  await leaveApp();
  expect(reads).not.toHaveBeenCalled();
  expect(phone.list()).toHaveLength(14);
  await act(async () => router.back());
  await settle();
  expect(reads).toHaveBeenCalled();
  expect(phone.list()).toEqual([]);
});

it('with the application open, is shown only when something is due and the person is not in a review nor an assessment', async () => {
  const shown = async () => (await phone.handler!.handleNotification()).shouldShowBanner;
  const app = await open(inside(luis));
  expect(await shown()).toBe(true);
  node.raw.exec('UPDATE app_user SET daily_new_limit = 0');
  expect(await shown()).toBe(false);
  await app.unmount();
  node.raw.exec('UPDATE app_user SET daily_new_limit = 20');
  for (const busy of ['/review', '/practice/5', '/attempt/mine']) {
    const there = await open(inside(luis), busy);
    expect(await shown()).toBe(false);
    await there.unmount();
  }
});

describe('touching a reminder', () => {
  const plan = { userId: 3, path: '/reinforcement/mine', institutionId: 2 };

  it('that opened the application waits for the session, also when it had expired', async () => {
    phone.touch(plan);
    const app = await open(outside({ userId: null }), '/access');
    expect(app.getPathname()).toBe('/access');
    mockSession = inside(luis);
    await act(async () => jest.requireActual<typeof import('expo-router')>('expo-router').router.replace('/student'));
    await settle();
    expect(app.getPathname()).toBe('/reinforcement/mine');
    expect(mockSetActive.mock.calls).toEqual([[2, 'student']]);
    expect(phone.touched).toBeNull();
  });

  it('of the day goes to Hoy', async () => {
    const app = await open(inside(luis), '/review');
    await act(async () => phone.touch({ userId: 3, path: '/student', institutionId: null }));
    await settle();
    expect(app.getPathname()).toBe('/student');
    expect(mockSetActive).not.toHaveBeenCalled();
  });

  describe('during an assessment', () => {
    const touchAt = async (url: string, data: Record<string, unknown>) => {
      const app = await open(inside(luis));
      await act(async () => jest.requireActual<typeof import('expo-router')>('expo-router').router.push(url as '/'));
      await act(async () => phone.touch(data));
      await settle();
      return app;
    };
    const press = async (name: string) => {
      await act(async () => void fireEvent.press(screen.getByRole('button', { name })));
      await settle();
    };

    it.each([
      ['the day', { userId: 3, path: '/student', institutionId: null }, '/student', 0],
      ['the plan of another institution', plan, '/reinforcement/mine', 1],
    ])('the one of %s asks before leaving it', async (_name, data, destination, changes) => {
      const app = await touchAt('/attempt/mine', data);
      expect(app.getPathname()).toBe('/attempt/mine');
      expect(screen.getByRole('header', { name: ASSESSMENT.title })).toBeTruthy();
      expect(ASSESSMENT.onAsk).toHaveBeenCalled();
      await press(ASSESSMENT.stay);
      expect(app.getPathname()).toBe('/attempt/mine');
      expect(screen.queryByText(ASSESSMENT.title)).toBeNull();
      expect(mockSetActive).not.toHaveBeenCalled();

      await act(async () => phone.touch(data));
      await settle();
      await press('Ir a mi repaso');
      expect(app.getPathname()).toBe(destination);
      expect(screen.queryByText(ASSESSMENT.title)).toBeNull();
      expect(mockSetActive).toHaveBeenCalledTimes(changes);
    });

    it('once it is finished, does not ask', async () => {
      mockIsFinished = true;
      const app = await touchAt('/attempt/mine', { userId: 3, path: '/student', institutionId: null });
      expect(app.getPathname()).toBe('/student');
    });
  });

  it.each([
    ['another account', { ...plan, userId: 9 }],
    ['an institution the person left', { ...plan, institutionId: 7 }],
  ])('of %s opens nothing', async (_name, data) => {
    const app = await open(inside(luis));
    await act(async () => phone.touch(data));
    await settle();
    expect(app.getPathname()).toBe('/student');
    expect(phone.touched).toBeNull();
    expect(screen.getByText('/student')).toBeTruthy();
  });
});
