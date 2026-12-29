import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, type User } from '../../../services/api/client';
import { SettingsScreen } from '../SettingsScreen';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

// The native pickers are replaced by a button that "chooses" a fixed value.
jest.mock('@react-native-community/datetimepicker', () => {
  const { Pressable, Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ mode, onChange }: { mode: string; onChange: (e: { type: string }, d: Date) => void }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`picker-${mode}`}
        onPress={() =>
          onChange({ type: 'set' }, mode === 'time' ? new Date(2026, 0, 1, 7, 30) : new Date(2004, 4, 9))
        }
      >
        <Text>picker</Text>
      </Pressable>
    ),
  };
});

let mockFinished: ((outcome: { error?: string }) => void) | null = null;
jest.mock('../../../services/sync/syncNow', () => ({
  onSyncFinished: (listener: (outcome: { error?: string }) => void) => {
    mockFinished = listener;
    return () => undefined;
  },
}));

jest.mock('../../../components/feedback', () => ({
  tapFeedback: jest.fn(),
  setVibrationEnabled: jest.fn(),
}));
const { setVibrationEnabled } = jest.requireMock('../../../components/feedback') as {
  setVibrationEnabled: jest.Mock;
};

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>);

const user: User = {
  id: 1,
  email: 'luis.perez@gmail.com',
  emailVerified: true,
  profileComplete: true,
  nationalId: 'V-20000001',
  firstNames: 'Luis',
  lastNames: 'Pérez',
  birthDate: null,
  sex: null,
  onboardingCompleted: true,
  memberships: [{ institutionId: 1, institutionName: 'UNERG', role: 'student', status: 'active', areaId: null }],
  enrollments: [
    {
      sectionId: 9,
      institutionId: 1,
      subjectName: 'SI3',
      sectionName: 'Sección 1',
      teacherName: 'María Hernández',
      status: 'active',
    },
  ],
  desiredRetention: 0.9,
  timeFactor: 1,
  dailyNewLimit: 20,
  notificationsEnabled: true,
  vibrationEnabled: true,
  reminderTime: '19:00',
  showNamePublicly: true,
};

async function setup(overrides: Partial<React.ComponentProps<typeof SettingsScreen>> = {}) {
  const props = {
    user,
    streak: null,
    onBack: jest.fn(),
    onSavePreferences: jest.fn(async () => undefined),
    onSavePersonalData: jest.fn(async () => undefined),
    password: { onRequestCode: jest.fn(async () => undefined), onReset: jest.fn(async () => undefined) },
    onBeforeLeaveSection: jest.fn(async () => undefined),
    onLeaveSection: jest.fn(async () => undefined),
    onOpenHelp: jest.fn(),
    onSignOut: jest.fn(),
    ...overrides,
  };
  await wrap(<SettingsScreen {...props} />);
  return props;
}

beforeEach(() => jest.clearAllMocks());

describe('SettingsScreen (23)', () => {
  it('shows every row of the mockup', async () => {
    await setup();
    expect(screen.getByRole('header', { name: 'Ajustes y cuenta' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Recordatorio diario' })).toBeTruthy();
    expect(screen.getByText('7:00 p. m.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Vibración' })).toBeTruthy();
    expect(screen.getByText('Al responder y al tocar los botones principales')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Mostrar mi nombre en mazos públicos' })).toBeTruthy();
    expect(screen.getByText('Si lo apagas, tus mazos no dicen quién los hizo')).toBeTruthy();
    expect(screen.getByText('Tarjetas nuevas por día')).toBeTruthy();
    expect(screen.getByText('Menos tarjetas, repasos más cortos')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    expect(screen.getByText('Racha')).toBeTruthy();
    expect(screen.getByText('Disponible cuando empieces a repasar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Congelar mañana' })).toBeNull();
    expect(screen.getByText('Mis secciones')).toBeTruthy();
    expect(screen.getByText('SI3 · Sección 1')).toBeTruthy();
    expect(screen.getByText('Prof. María Hernández')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ayuda y guía de inicio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Datos personales y contraseña' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    expect(screen.queryByText(/sonido/i)).toBeNull();
  });

  it('shows the local streak and its freezes when it exists', async () => {
    const onFreeze = jest.fn();
    await setup({ streak: { currentDays: 6, freezesAvailable: 1, tomorrowFrozen: false, reviewedToday: true }, onFreeze });
    expect(screen.getByText('Racha de 6 días')).toBeTruthy();
    expect(screen.getByText('1 congelación disponible para un día sin repasar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Congelar mañana' }));
    expect(onFreeze).not.toHaveBeenCalled();
    expect(screen.getByRole('header', { name: '¿Congelar mañana?' })).toBeTruthy();
    expect(screen.getByText(/^Usas 1 congelación: si mañana no repasas, no pierdes la racha\./)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, congelar' }));
    expect(onFreeze).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('¿Congelar mañana?')).toBeNull();
  });

  it('without a review today, says that freezing tomorrow does not save the streak before spending it', async () => {
    const onFreeze = jest.fn();
    await setup({ streak: { currentDays: 6, freezesAvailable: 1, tomorrowFrozen: false, reviewedToday: false }, onFreeze });
    const freeze = () => fireEvent.press(screen.getByRole('button', { name: 'Congelar mañana' }));
    await freeze();
    expect(screen.getByRole('header', { name: 'Todavía no has repasado hoy' })).toBeTruthy();
    expect(screen.getByText(/si hoy no repasas, pierdes la racha/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText('Todavía no has repasado hoy')).toBeNull();
    expect(onFreeze).not.toHaveBeenCalled();
    await freeze();
    await fireEvent.press(screen.getByRole('button', { name: 'Congelar de todos modos' }));
    expect(onFreeze).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Todavía no has repasado hoy')).toBeNull();
  });

  it.each([
    ['there is no streak', { currentDays: 0, freezesAvailable: 1, tomorrowFrozen: false, reviewedToday: true }],
    ['no freeze is left', { currentDays: 6, freezesAvailable: 0, tomorrowFrozen: false, reviewedToday: true }],
    ['tomorrow is already frozen', { currentDays: 6, freezesAvailable: 1, tomorrowFrozen: true, reviewedToday: true }],
  ])('does not offer to freeze when %s', async (_, streak) => {
    await setup({ streak, onFreeze: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Congelar mañana' })).toBeNull();
  });

  it('saves each switch (RF-37, RF-55) and applies the vibration setting right away', async () => {
    const props = await setup();
    await fireEvent.press(screen.getByRole('switch', { name: 'Recordatorio diario' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ notificationsEnabled: false });
    expect(screen.getByRole('switch', { name: 'Recordatorio diario' }).props.accessibilityState).toMatchObject({
      checked: false,
    });

    await fireEvent.press(screen.getByRole('switch', { name: 'Vibración' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ vibrationEnabled: false });
    expect(setVibrationEnabled).toHaveBeenLastCalledWith(false);

    await fireEvent.press(screen.getByRole('switch', { name: 'Mostrar mi nombre en mazos públicos' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ showNamePublicly: false });
  });

  it('restores the vibration setting and shows the message when saving fails', async () => {
    const onSavePreferences = jest.fn(async () => {
      throw new ApiError(0, 'NETWORK', 'No pudimos conectar con Memora. Revisa tu conexión a internet e intenta de nuevo.');
    });
    await setup({ onSavePreferences });
    await fireEvent.press(screen.getByRole('switch', { name: 'Vibración' }));
    expect(setVibrationEnabled).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('switch', { name: 'Vibración' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(
      screen.getByText('No pudimos conectar con Memora. Revisa tu conexión a internet e intenta de nuevo.'),
    ).toBeTruthy();
    await act(async () => mockFinished?.({ error: 'sin red' }));
    expect(screen.getByText(/^No pudimos conectar/)).toBeTruthy();
    await act(async () => mockFinished?.({}));
    expect(screen.queryByText(/^No pudimos conectar/)).toBeNull();
  });

  it('a sync does not hide an error that was not the connection', async () => {
    const onSavePreferences = jest.fn(async () => {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Revisa los datos.');
    });
    await setup({ onSavePreferences });
    await fireEvent.press(screen.getByRole('switch', { name: 'Vibración' }));
    await act(async () => mockFinished?.({}));
    expect(screen.getByText('Revisa los datos.')).toBeTruthy();
  });

  it('changes the reminder time and the daily new limit', async () => {
    const props = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'Hora del recordatorio: 7:00 p. m.' }));
    await fireEvent.press(screen.getByRole('button', { name: 'picker-time' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ reminderTime: '07:30' });
    expect(screen.getByText('7:30 a. m.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Más: Tarjetas nuevas por día' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ dailyNewLimit: 25 });
    expect(screen.getByText('25')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Menos: Tarjetas nuevas por día' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Menos: Tarjetas nuevas por día' }));
    expect(props.onSavePreferences).toHaveBeenLastCalledWith({ dailyNewLimit: 15 });
  });

  it('leaves a section only after confirming (RF-35)', async () => {
    const props = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de SI3 · Sección 1' }));
    expect(props.onLeaveSection).not.toHaveBeenCalled();
    expect(screen.getByText('¿Salir de SI3 · Sección 1?')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText('¿Salir de SI3 · Sección 1?')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Salir de SI3 · Sección 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de la sección' }));
    expect(props.onBeforeLeaveSection).toHaveBeenCalledWith(9, false);
    expect(props.onLeaveSection).toHaveBeenCalledWith(9);
  });

  it('can still cancel while it checks what is pending, and then does not leave', async () => {
    const checks: (() => void)[] = [];
    let finishLeaving = () => {};
    const props = await setup({
      onBeforeLeaveSection: jest.fn(() => new Promise<void>((resolve) => checks.push(resolve))),
      onLeaveSection: jest.fn(() => new Promise<void>((resolve) => (finishLeaving = resolve))),
    });
    const ask = async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Salir de SI3 · Sección 1' }));
      // Not awaited: the press ends when the person has left.
      const button = screen.getByRole('button', { name: 'Salir de la sección' });
      await act(async () => void fireEvent.press(button));
    };
    await ask();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    await act(async () => checks[0]());
    expect(props.onLeaveSection).not.toHaveBeenCalled();
    expect(screen.queryByText('¿Salir de SI3 · Sección 1?')).toBeNull();

    // It does not hold back the next time. Once it is asked to the server, it can no longer be cancelled.
    await ask();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
    await act(async () => checks[1]());
    expect(props.onLeaveSection).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await act(async () => finishLeaving());
    expect(screen.queryByText('¿Salir de SI3 · Sección 1?')).toBeNull();

    // Closing the screen is cancelling too.
    await ask();
    await screen.unmount();
    await act(async () => checks[2]());
    expect(props.onLeaveSection).toHaveBeenCalledTimes(1);
  });

  it('with an assessment in progress on another phone, says it and leaves only if the person insists', async () => {
    const onBeforeLeaveSection = jest.fn(async (_sectionId: number, anyway: boolean) => {
      if (!anyway) throw new ApiError(0, 'ATTEMPT_ELSEWHERE', 'Tienes una evaluación en curso en otro teléfono: Unidad 2.');
    });
    const { onLeaveSection } = await setup({ onBeforeLeaveSection });
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de SI3 · Sección 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de la sección' }));
    expect(screen.getByText('Tienes una evaluación en curso en otro teléfono: Unidad 2.')).toBeTruthy();
    // Asking again starts from the beginning.
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de SI3 · Sección 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de la sección' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salir de todos modos' }));
    expect(onBeforeLeaveSection.mock.calls).toEqual([[9, false], [9, false], [9, true]]);
    expect(onLeaveSection).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('¿Salir de SI3 · Sección 1?')).toBeNull();
  });

  it('with changes not sent, says they are kept for this account before signing out', async () => {
    const props = await setup({ countUnsent: jest.fn(async () => 3) });
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByText('Tienes 3 cambios sin enviar')).toBeTruthy();
    expect(screen.getByText(/se envían cuando vuelvas a entrar aquí con tu cuenta/)).toBeTruthy();
    expect(props.onSignOut).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText('Tienes 3 cambios sin enviar')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByText('Tienes 3 cambios sin enviar');
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
  });

  it('signs out at once when everything was sent or the count cannot be read', async () => {
    const countUnsent = jest.fn().mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('x'));
    const props = await setup({ countUnsent });
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(props.onSignOut).toHaveBeenCalledTimes(2);
  });

  it('hides Mis secciones without sections', async () => {
    await setup({ user: { ...user, enrollments: [] } });
    expect(screen.queryByText('Mis secciones')).toBeNull();
  });

  it('opens the guide and signs out', async () => {
    const props = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'Ayuda y guía de inicio' }));
    expect(props.onOpenHelp).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(props.onSignOut).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(props.onBack).toHaveBeenCalled();
  });

  it('changes the password with a code sent to the email of the account', async () => {
    const password = { onRequestCode: jest.fn(async () => undefined), onReset: jest.fn(async (_code: string, _password: string) => undefined) };
    await setup({ password });
    const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
    await press('Datos personales y contraseña');
    await press('Cambiar contraseña');
    expect(screen.getByRole('header', { name: 'Cambia tu contraseña' })).toBeTruthy();
    expect(screen.getByText('luis.perez@gmail.com')).toBeTruthy();
    expect(screen.queryByLabelText('Correo electrónico')).toBeNull();
    await press('Enviar código');
    expect(password.onRequestCode).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Te enviamos un código\. Vence en 15 minutos/)).toBeTruthy();
    expect(screen.queryByText('Cambiar correo')).toBeNull();

    password.onReset.mockRejectedValueOnce(new ApiError(400, 'CODE_INVALID', 'El código no es correcto.'));
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '482015');
    await fireEvent.changeText(screen.getByLabelText('Contraseña nueva'), 'clave-nueva');
    await press('Guardar contraseña');
    expect(screen.getByText('El código no es correcto.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Código de verificación'), '482016');
    await press('Guardar contraseña');
    expect(password.onReset).toHaveBeenLastCalledWith('482016', 'clave-nueva');
    expect(screen.getByText('Tu contraseña ya cambió. Úsala la próxima vez que inicies sesión.')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Datos y contraseña' })).toBeTruthy();
  });

  it('edits the optional birth date and sex (RF-56) and goes back to the settings', async () => {
    const props = await setup();
    await fireEvent.press(screen.getByRole('button', { name: 'Datos personales y contraseña' }));
    expect(screen.getByRole('header', { name: 'Datos y contraseña' })).toBeTruthy();
    expect(screen.getByText('V-20000001')).toBeTruthy();
    expect(screen.getByText('Luis Pérez')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Fecha de nacimiento: sin indicar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'picker-date' }));
    await fireEvent.press(screen.getByRole('button', { name: /^Sexo/ }));
    await fireEvent.press(screen.getByText('Femenino'));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(props.onSavePersonalData).toHaveBeenCalledWith({ birthDate: '2004-05-09', sex: 'female' });
    expect(screen.getByRole('header', { name: 'Ajustes y cuenta' })).toBeTruthy();
    expect(screen.getByText('Tus datos personales quedaron guardados.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Datos personales y contraseña' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(screen.queryByText('Tus datos personales quedaron guardados.')).toBeNull();
  });
});
