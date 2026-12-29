// Opening an invitation link over the real router: the session and the storage of the phone are doubles.
import { Slot, Stack, useLocalSearchParams, usePathname } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';
import type { User } from '../../../services/api/client';
import { forgetInvitation, keepInvitation } from '../../../services/invitation';
import { useInProgress } from '../../shell/inProgress';
import { InvitationRunner } from '../InvitationRunner';

const mockKept = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockKept.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockKept.set(key, value),
  deleteItemAsync: async (key: string) => void mockKept.delete(key),
}));
jest.mock('expo-haptics', () => ({ selectionAsync: async () => undefined }));

const KEY = 'memora.pendingInvitation';
const base = { id: 3, emailVerified: true, profileComplete: true, onboardingCompleted: true, memberships: [], enrollments: [] } as unknown as User;
const student = { ...base, memberships: [{ institutionId: 1, role: 'student', status: 'active' }] } as unknown as User;

let mockUser: User | null;
let mockChoice: string | null = null;
jest.mock('../../auth/session', () => ({
  useSession: () => ({ user: mockUser, signupChoice: mockChoice, activeInstitutionId: 1, activeRole: null }),
}));

const Page = () => <Text>{`${usePathname()} ${useLocalSearchParams<{ code?: string }>().code ?? ''}`}</Text>;
const ASSESSMENT = { title: 'Tienes una evaluación en curso', text: 'Puedes seguir después.', stay: 'Seguir en la evaluación' };
const AttemptPage = () => {
  useInProgress(ASSESSMENT);
  return <Page />;
};
const pages = {
  _layout: () => (
    <>
      <Slot />
      <InvitationRunner />
    </>
  ),
  access: Page,
  '(app)/_layout': () => <Stack />,
  '(app)/index': Page,
  '(app)/student': Page,
  '(app)/attempt': AttemptPage,
  '(app)/join-section': Page,
};
const open = async (initialUrl: string, user: User | null) => {
  mockUser = user;
  await renderRouter(pages, { initialUrl });
  await act(async () => undefined);
};
const touch = (code = 'SK3A26') => act(async () => keepInvitation(code));

beforeEach(() => {
  mockChoice = null;
  forgetInvitation();
  mockKept.clear();
});

it('opens Unirse a una sección with the code, once', async () => {
  await open('/student', student);
  await touch();
  expect(screen.getByText('/join-section SK3A26')).toBeTruthy();
  expect(mockKept.has(KEY)).toBe(false);
  await touch('TQ7W9M');
  expect(screen.getByText('/join-section TQ7W9M')).toBeTruthy();
});

it.each([
  ['a teacher without an institution', '/', 'teacher'],
  ['who studies on their own', '/student', null],
])('%s gets it over their first screen', async (_, path, choice) => {
  mockChoice = choice;
  await open(path, base);
  await touch();
  expect(screen).toHavePathname('/join-section');
});

it.each([
  ['signed out', '/access', null],
  ['in the guide', '/', { ...base, onboardingCompleted: false }],
  ['before the tabs of the role open', '/', student],
] as const)('waits %s, keeping it on the phone', async (_, path, user) => {
  await open(path, user);
  await touch();
  expect(screen).toHavePathname(path);
  expect(JSON.parse(mockKept.get(KEY)!)).toMatchObject({ code: 'SK3A26' });
});

it('asks before leaving an assessment', async () => {
  await open('/attempt', student);
  await touch();
  expect(screen).toHavePathname('/attempt');
  expect(screen.getByText(ASSESSMENT.title)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Ver la sección' }));
  expect(screen).toHavePathname('/join-section');
});

describe('after the application closed', () => {
  const restart = async (hours: number) => {
    mockKept.set(KEY, JSON.stringify({ code: 'SK3A26', at: Date.now() - hours * 3_600_000 }));
    const fresh: { exports?: typeof import('../../../services/invitation') } = {};
    jest.isolateModules(() => {
      fresh.exports = jest.requireActual('../../../services/invitation');
    });
    await fresh.exports!.recoverInvitation();
    return mockKept.has(KEY);
  };
  it('the one from today is still there and an old one is dropped', async () => {
    expect(await restart(2)).toBe(true);
    expect(await restart(25)).toBe(false);
  });
});
