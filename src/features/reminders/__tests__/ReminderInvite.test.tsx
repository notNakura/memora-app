// The invitation of Hoy over the real store: only the phone, its storage and the router are doubles.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { User } from '../../../services/api/client';
import { ANDROID_ASKABLE, ASKABLE, BLOCKED, phone } from '../__fixtures__/phone';
import { askPermission } from '../device';
import { ReminderInvite } from '../ReminderInvite';

jest.mock('expo-notifications', () => jest.requireActual<typeof import('../__fixtures__/phone')>('../__fixtures__/phone').notificationsDouble);
jest.mock('expo-haptics', () => ({ selectionAsync: async () => undefined }));
const mockStored = new Map<string, string>();
let mockCanRead = true;
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => {
    if (!mockCanRead) throw new Error('no se puede leer');
    return mockStored.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => void mockStored.set(key, value),
}));
let mockFocus: () => void;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => () => void) => {
    mockFocus = effect;
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]);
  },
}));

const luis = { id: 3 } as User;
const TITLE = '¿Te recordamos tus repasos?';
beforeEach(() => {
  phone.reset();
  phone.permission = ASKABLE;
  mockStored.clear();
  mockCanRead = true;
});
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const show = async (user: User = luis) => {
  await render(<ReminderInvite user={user} />);
  await settle();
};
const isInvited = () => screen.queryByText(TITLE) !== null;
const accept = async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'Activar el recordatorio diario' }));
  await settle();
};

it.each([
  ['an iPhone', ASKABLE],
  ['Android', ANDROID_ASKABLE],
])('on %s, invites who has it on and was never asked, with their time, and asks only when they accept', async (_name, permission) => {
  phone.permission = permission;
  await show({ ...luis, reminderTime: '07:30' } as User);
  expect(isInvited()).toBe(true);
  expect(screen.getByText(/7:30\sa\.\sm\./)).toBeTruthy();
  expect(phone.asked).toBe(0);
  await accept();
  expect(phone.asked).toBe(1);
  expect(isInvited()).toBe(false);
});

it.each([
  ['the phone already allows it', { permission: phone.permission }, {}],
  ['the phone blocks it', { permission: BLOCKED }, {}],
  ['they turned it off', { permission: ASKABLE }, { notificationsEnabled: false }],
])('does not invite when %s', async (_name, { permission }, user) => {
  phone.permission = permission;
  await show({ ...luis, ...user } as User);
  expect(isInvited()).toBe(false);
  expect(phone.asked).toBe(0);
});

it('does not invite who already said no in Ajustes, although Android would let it be asked once more', async () => {
  phone.permission = ANDROID_ASKABLE;
  phone.answer = ANDROID_ASKABLE;
  await askPermission();
  await show();
  expect(isInvited()).toBe(false);
  // The permission is of the phone: nor another account.
  await screen.unmount();
  await show({ id: 4 } as User);
  expect(isInvited()).toBe(false);
});

it('dismissed, it does not come back for that account on this phone, and another account still sees it', async () => {
  await show();
  await fireEvent.press(screen.getByRole('link', { name: 'Ahora no' }));
  await settle();
  expect(isInvited()).toBe(false);
  expect(phone.asked).toBe(0);
  await act(async () => mockFocus());
  await settle();
  expect(isInvited()).toBe(false);
  await screen.unmount();
  await show();
  expect(isInvited()).toBe(false);
  await screen.unmount();
  await show({ id: 4 } as User);
  expect(isInvited()).toBe(true);
});

it('accepted and then refused on the phone, it does not insist', async () => {
  phone.answer = ASKABLE; // Closed without answering.
  await show();
  await accept();
  await act(async () => mockFocus());
  await settle();
  expect(phone.asked).toBe(1);
  expect(isInvited()).toBe(false);
});

it('goes away if it was answered in Ajustes, and is not shown when what was answered cannot be read', async () => {
  await show();
  phone.permission = phone.answer;
  await act(async () => mockFocus());
  await settle();
  expect(isInvited()).toBe(false);
  await screen.unmount();
  phone.permission = ASKABLE;
  mockCanRead = false;
  await show();
  expect(isInvited()).toBe(false);
});
