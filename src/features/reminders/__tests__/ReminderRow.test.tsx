import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { DEFAULT_PREFERENCES } from '../../profile/preferences';
import { ASKABLE, BLOCKED, phone } from '../__fixtures__/phone';
import { MISSING, ReminderRow } from '../ReminderRow';

jest.mock('expo-notifications', () => jest.requireActual<typeof import('../__fixtures__/phone')>('../__fixtures__/phone').notificationsDouble);
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

let stateListeners: ((state: 'active') => void)[];
beforeEach(() => {
  phone.reset();
  stateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    stateListeners.push(listener as (state: 'active') => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => jest.restoreAllMocks());

const show = async (notificationsEnabled: boolean) => {
  const save = jest.fn(async () => undefined);
  await render(<ReminderRow preferences={{ ...DEFAULT_PREFERENCES, notificationsEnabled }} save={save} />);
  await act(async () => undefined);
  return save;
};
const toggle = () => screen.getByRole('switch', { name: 'Recordatorio diario' });
const isOn = () => toggle().props.accessibilityState.checked;
const press = async () => {
  await fireEvent.press(toggle());
  await act(async () => undefined);
};

it('an account that has it on without the permission: says it is missing, and asks only when it is turned on', async () => {
  phone.permission = ASKABLE;
  const save = await show(true);
  expect(isOn()).toBe(false);
  expect(screen.getByText(MISSING.askable)).toBeTruthy();
  expect(phone.asked).toBe(0);
  await press();
  expect(phone.asked).toBe(1);
  expect(isOn()).toBe(true);
  expect(screen.queryByText(MISSING.askable)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it('when the person says no, explains it, opens the settings of the phone and notices when they come back', async () => {
  phone.permission = ASKABLE;
  phone.answer = ASKABLE; // Android would still ask once more.
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await show(true);
  await press();
  expect(isOn()).toBe(false);
  expect(screen.getByText(MISSING.blocked)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Abrir ajustes del teléfono' }));
  expect(openSettings).toHaveBeenCalled();
  phone.permission = { status: 'granted', canAskAgain: true };
  await act(async () => stateListeners.forEach((listener) => listener('active')));
  expect(isOn()).toBe(true);
  expect(screen.queryByText(MISSING.blocked)).toBeNull();
});

it('turning it on saves it, also when the phone does not allow it yet; turning it off never asks', async () => {
  phone.permission = phone.answer = BLOCKED;
  const save = await show(false);
  expect(screen.queryByText(MISSING.blocked)).toBeNull();
  await press();
  expect(save.mock.calls).toEqual([[{ notificationsEnabled: true }]]);
  await screen.unmount();
  phone.reset();
  const saveOff = await show(true);
  await press();
  expect(saveOff.mock.calls).toEqual([[{ notificationsEnabled: false }]]);
  expect(phone.asked).toBe(0);
});
