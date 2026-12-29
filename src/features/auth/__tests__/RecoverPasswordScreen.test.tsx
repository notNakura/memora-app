import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, NETWORK_ERROR_MESSAGE } from '../../../services/api/client';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));

const mockSession = {
  lastEmail: null as string | null,
  signIn: jest.fn(async (_email: string, _password: string) => undefined),
  register: jest.fn(async () => undefined),
  requestPasswordReset: jest.fn(async (_email: string) => undefined),
  resetPassword: jest.fn(async (_email: string, _code: string, _password: string) => undefined),
};
jest.mock('../session', () => ({ useSession: () => mockSession }));

import AccessRoute from '../../../app/(auth)/index';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const EMAIL = 'luis.perez@gmail.com';
const SENT = /Si hay una cuenta verificada con ese correo, te enviamos un código\./;
const INVALID = 'El código no es correcto o ya venció. Revísalo o pide uno nuevo.';
const tooMany = () =>
  new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Demasiados intentos. Intenta de nuevo en 14 minutos.', {}, null, 840);
const offline = () => new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);

const press = (role: 'button' | 'link', name: string) => fireEvent.press(screen.getByRole(role, { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const tick = (seconds: number) => act(() => jest.advanceTimersByTime(seconds * 1000));

/** Opens Ingreso (01), writes the email and goes to the recovery. */
async function openRecovery(email = EMAIL) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AccessRoute />
    </SafeAreaProvider>,
  );
  if (email) await type('Correo electrónico', email);
  await fireEvent.press(screen.getByRole('tab', { name: 'Iniciar sesión' }));
  await press('link', '¿Olvidaste tu contraseña?');
}

async function openPasswordStep() {
  await openRecovery();
  await press('button', 'Enviar código');
}

async function fillAndSave(code = '482015', password = 'clave-nueva') {
  await type('Código de verificación', code);
  await type('Contraseña nueva', password);
  await press('button', 'Guardar contraseña');
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSession.requestPasswordReset.mockResolvedValue(undefined);
  mockSession.resetPassword.mockResolvedValue(undefined);
  mockSession.signIn.mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());

describe('Recuperar la contraseña desde Ingreso (01, CU-01 1b, RF-36)', () => {
  it('starts with the email written in Ingreso and checks it before asking for the code', async () => {
    await openRecovery('');
    expect(screen.getByRole('header', { name: 'Recupera tu contraseña' })).toBeTruthy();
    await press('button', 'Enviar código');
    expect(screen.getByText('Escribe tu correo.')).toBeTruthy();
    expect(mockSession.requestPasswordReset).not.toHaveBeenCalled();
    await type('Correo electrónico', EMAIL);
    await press('button', 'Enviar código');
    expect(mockSession.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
  });

  it('asks for the code, then changes the password and signs in', async () => {
    await openPasswordStep();
    expect(screen.getByRole('header', { name: 'Elige una contraseña nueva' })).toBeTruthy();
    expect(screen.getByText(SENT)).toBeTruthy();
    expect(screen.getByText('Usa al menos 8 caracteres.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mostrar contraseña' })).toBeTruthy();
    await fillAndSave();
    expect(mockSession.resetPassword).toHaveBeenCalledWith(EMAIL, '482015', 'clave-nueva');
    expect(mockSession.signIn).toHaveBeenCalledWith(EMAIL, 'clave-nueva');
  });

  it('goes back to Ingreso with the email when the password changed but signing in failed', async () => {
    mockSession.signIn.mockRejectedValueOnce(offline());
    await openPasswordStep();
    await fillAndSave();
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeTruthy();
    expect(screen.getByLabelText('Correo electrónico').props.value).toBe(EMAIL);
    expect(screen.getByLabelText('Contraseña').props.value).toBe('');
    expect(screen.getByText('Tu contraseña ya cambió. Inicia sesión con la nueva.')).toBeTruthy();
  });

  it('checks the code and the password before sending them', async () => {
    await openPasswordStep();
    await fillAndSave('482', 'corta');
    expect(screen.getByText('Escribe los 6 dígitos del código.')).toBeTruthy();
    expect(screen.getByText('La contraseña debe tener al menos 8 caracteres.')).toBeTruthy();
    expect(mockSession.resetPassword).not.toHaveBeenCalled();
  });

  it('waits 60 seconds to ask for another code and shows the countdown', async () => {
    await openPasswordStep();
    await tick(18);
    expect(screen.getByText('Pedir otro código en 0:42')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Pedir otro código' })).toBeNull();
    await tick(42);
    await press('link', 'Pedir otro código');
    expect(mockSession.requestPasswordReset).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Pedir otro código en 1:00')).toBeTruthy();
  });

  it('going back a step does not skip the wait for the same email, but another email gets its own code', async () => {
    await openPasswordStep();
    await tick(10);
    await press('link', 'Cambiar correo');
    await press('button', 'Enviar código');
    expect(mockSession.requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Pedir otro código en 0:50')).toBeTruthy();

    await press('button', 'Volver al paso 1');
    await type('Correo electrónico', 'otro@gmail.com');
    await press('button', 'Enviar código');
    expect(mockSession.requestPasswordReset).toHaveBeenLastCalledWith('otro@gmail.com');
    expect(screen.getByText('Pedir otro código en 1:00')).toBeTruthy();
  });

  it('a wrong or expired code is explained under the code, which is cleared; the password stays', async () => {
    mockSession.resetPassword.mockRejectedValueOnce(new ApiError(400, 'CODE_INVALID', INVALID, { code: 'x' }));
    await openPasswordStep();
    await fillAndSave('000000');
    expect(screen.getByText(INVALID)).toBeTruthy();
    expect(screen.getByLabelText('Código de verificación').props.value).toBe('');
    expect(screen.getByLabelText('Contraseña nueva').props.value).toBe('clave-nueva');
    expect(mockSession.signIn).not.toHaveBeenCalled();
  });

  it('too many attempts and no connection are explained in both steps', async () => {
    mockSession.requestPasswordReset.mockRejectedValueOnce(offline()).mockRejectedValueOnce(tooMany());
    await openRecovery();
    await press('button', 'Enviar código');
    expect(screen.getByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toBeTruthy();
    await press('button', 'Enviar código');
    expect(screen.getByRole('alert', { name: 'Demasiados intentos. Intenta de nuevo en 14 minutos.' })).toBeTruthy();

    await press('button', 'Enviar código');
    mockSession.resetPassword.mockRejectedValueOnce(offline()).mockRejectedValueOnce(tooMany());
    await fillAndSave();
    expect(screen.getByRole('alert', { name: NETWORK_ERROR_MESSAGE })).toBeTruthy();
    expect(screen.getByLabelText('Código de verificación').props.value).toBe('482015');
    await press('button', 'Guardar contraseña');
    expect(screen.getByRole('alert', { name: 'Demasiados intentos. Intenta de nuevo en 14 minutos.' })).toBeTruthy();
  });

  it('too many codes asked: the countdown waits what the server says', async () => {
    await openPasswordStep();
    await tick(60);
    mockSession.requestPasswordReset.mockRejectedValueOnce(tooMany());
    await press('link', 'Pedir otro código');
    expect(screen.getByText('Pedir otro código en 14:00')).toBeTruthy();
  });

  it('"Ya tengo un código" uses the code an administrator asked for, without sending another', async () => {
    await openRecovery();
    await press('link', 'Ya tengo un código');
    expect(mockSession.requestPasswordReset).not.toHaveBeenCalled();
    expect(screen.queryByText(SENT)).toBeNull();
    expect(screen.getByText(`Escribe el código que llegó a ${EMAIL}.`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pedir otro código' })).toBeTruthy();
    await fillAndSave();
    expect(mockSession.resetPassword).toHaveBeenCalledWith(EMAIL, '482015', 'clave-nueva');
  });

  it('the back button returns to Ingreso, in Iniciar sesión and with the email', async () => {
    await openRecovery();
    await press('button', 'Volver a Ingreso');
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeTruthy();
    expect(screen.getByLabelText('Correo electrónico').props.value).toBe(EMAIL);
  });
});
