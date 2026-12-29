import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../../../services/api/client';
import { AuthScreen } from '../AuthScreen';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function renderScreen(props: Partial<Parameters<typeof AuthScreen>[0]> = {}) {
  const handlers = {
    onSignIn: jest.fn(() => Promise.resolve()),
    onRegister: jest.fn(() => Promise.resolve()),
    onForgotPassword: jest.fn(),
    ...props,
  };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AuthScreen {...handlers} />
    </SafeAreaProvider>,
  );
  return handlers;
}

const fill = async (email: string, password: string) => {
  await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), email);
  await fireEvent.changeText(screen.getByLabelText('Contraseña'), password);
};

const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const submit = (name: 'Crear cuenta' | 'Iniciar sesión') => fireEvent.press(screen.getByRole('button', { name }));
const FORGOT = { name: '¿Olvidaste tu contraseña?' };

const emailTaken = () =>
  Promise.reject(
    new ApiError(409, 'EMAIL_TAKEN', 'Ya existe una cuenta verificada con este correo.', {
      email: 'Ya existe una cuenta con este correo. Inicia sesión o recupera tu contraseña.',
    }),
  );

describe('AuthScreen (pantalla 01, paso 1 de 3)', () => {
  it('Crear cuenta says what it is for, what the password needs and what each use leads to', async () => {
    await renderScreen();
    expect(screen.getByRole('header', { name: 'Crea tu cuenta' })).toBeTruthy();
    expect(screen.getByText('Para usar Memora por primera vez.')).toBeTruthy();
    expect(screen.getByText('Paso 1 de 3 · luego confirmas tu correo')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Crear cuenta' })).toBeSelected();
    expect(screen.getByText('Usa al menos 8 caracteres.')).toBeTruthy();
    expect(screen.getByText('Luego te unes a tu sección con su código')).toBeTruthy();
    expect(screen.getByText('Luego te unes a tu institución y ella confirma tu rol')).toBeTruthy();
    expect(screen.getByText('Luego registras tu universidad o curso')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('Iniciar sesión has its own title, the way to recover the password and nothing about creating an account', async () => {
    await renderScreen();
    await tab('Iniciar sesión');
    expect(screen.getByRole('header', { name: 'Hola de nuevo' })).toBeTruthy();
    expect(screen.getByText('Entra con la cuenta que ya tienes y sigue repasando.')).toBeTruthy();
    expect(screen.getByRole('link', FORGOT)).toBeTruthy();
    expect(screen.queryByText('Crea tu cuenta')).toBeNull();
    expect(screen.queryByText('¿Cómo usarás Memora?')).toBeNull();
    expect(screen.queryByText('Usa al menos 8 caracteres.')).toBeNull();
  });

  it.each([
    ['Soy estudiante', 'student'],
    ['Soy profesor', 'teacher'],
    ['Coordino una institución', 'institution'],
  ])('«%s» is seen as chosen and creates the account with that use', async (title, choice) => {
    const { onRegister, onSignIn } = await renderScreen();
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(`^${title}`) }));
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
    expect(screen.getByRole('radio', { name: new RegExp(`^${title}`) })).toBeChecked();
    await fill('  luis.perez@gmail.com ', 'clave-segura');
    await submit('Crear cuenta');
    expect(onRegister).toHaveBeenCalledWith('luis.perez@gmail.com', 'clave-segura', choice);
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('says which data is missing or wrong, and stops saying it when it is written again', async () => {
    const { onRegister } = await renderScreen();
    await submit('Crear cuenta');
    expect(screen.getByText('Escribe tu correo.')).toBeTruthy();
    expect(screen.getByText('Escribe tu contraseña.')).toBeTruthy();
    await fill('luis', 'corta');
    expect(screen.queryByText('Escribe tu correo.')).toBeNull();
    expect(screen.queryByText('Escribe tu contraseña.')).toBeNull();
    await submit('Crear cuenta');
    expect(screen.getByText('Escribe un correo válido.')).toBeTruthy();
    expect(screen.getByText('La contraseña debe tener al menos 8 caracteres.')).toBeTruthy();
    expect(onRegister).not.toHaveBeenCalled();
  });

  it('the keyboard does not create the account before the person sees the uses', async () => {
    const { onRegister } = await renderScreen();
    await fill('luis.perez@gmail.com', 'clave-segura');
    await fireEvent(screen.getByLabelText('Contraseña'), 'submitEditing');
    expect(onRegister).not.toHaveBeenCalled();
  });

  it('EMAIL_TAKEN offers to sign in with that email or to recover the password', async () => {
    const { onSignIn, onForgotPassword } = await renderScreen({ onRegister: jest.fn(emailTaken) });
    await fill('ana@unerg.edu.ve', 'clave-segura');
    expect(screen.queryByRole('link', FORGOT)).toBeNull();
    await submit('Crear cuenta');

    expect(
      await screen.findByText('Ya existe una cuenta con este correo. Inicia sesión o recupera tu contraseña.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', FORGOT));
    expect(onForgotPassword).toHaveBeenCalledWith('ana@unerg.edu.ve');
    await fireEvent.press(screen.getByRole('link', { name: 'Iniciar sesión con este correo' }));

    expect(screen.getByRole('tab', { name: 'Iniciar sesión' })).toBeSelected();
    expect(screen.getByLabelText('Correo electrónico').props.value).toBe('ana@unerg.edu.ve');
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('EMAIL_TAKEN is about that email: with another one the way out goes away', async () => {
    await renderScreen({ onRegister: jest.fn(emailTaken) });
    await fill('ana@unerg.edu.ve', 'clave-segura');
    await submit('Crear cuenta');
    await screen.findByRole('link', FORGOT);
    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'ana.r@unerg.edu.ve');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/Ya existe una cuenta/)).toBeNull();
  });

  it('going from one form to the other keeps the email, not the password nor the errors', async () => {
    await renderScreen();
    await fill('luis.perez@gmail.com', 'corta');
    await fireEvent.press(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    await submit('Crear cuenta');
    await tab('Crear cuenta');
    expect(screen.getByLabelText('Contraseña').props.value).toBe('corta');
    await tab('Iniciar sesión');
    expect(screen.getByLabelText('Correo electrónico').props.value).toBe('luis.perez@gmail.com');
    expect(screen.getByLabelText('Contraseña').props.value).toBe('');
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
    expect(screen.queryByText(/al menos 8 caracteres/)).toBeNull();
  });

  it('shows and hides the password, and says it to a screen reader', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await renderScreen();
    for (const name of ['Crear cuenta', 'Iniciar sesión']) {
      await tab(name);
      expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
      await fireEvent.press(screen.getByRole('button', { name: 'Mostrar contraseña' }));
      expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(false);
      expect(announce).toHaveBeenLastCalledWith('Contraseña visible');
      await fireEvent.press(screen.getByRole('button', { name: 'Ocultar contraseña' }));
      expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
      expect(announce).toHaveBeenLastCalledWith('Contraseña oculta');
    }
    announce.mockRestore();
  });

  it('prefills the email after "Cambiar correo"', async () => {
    await renderScreen({ initialEmail: 'ana@unerg.edu.ve' });
    expect(screen.getByLabelText('Correo electrónico').props.value).toBe('ana@unerg.edu.ve');
    expect(screen.getByRole('tab', { name: 'Crear cuenta' })).toBeSelected();
  });

  it('signs in with any password: whether it is right is for the server to say', async () => {
    const { onSignIn, onRegister } = await renderScreen({ initialMode: 'login' });
    await fill('ana@unerg.edu.ve', 'corta');
    await submit('Iniciar sesión');
    expect(onSignIn).toHaveBeenCalledWith('ana@unerg.edu.ve', 'corta');
    expect(onRegister).not.toHaveBeenCalled();
  });

  it('shows the server message when signing in fails', async () => {
    await renderScreen({
      initialMode: 'login',
      onSignIn: jest.fn(() =>
        Promise.reject(new ApiError(401, 'INVALID_CREDENTIALS', 'El correo o la contraseña no son correctos.')),
      ),
    });
    await fill('ana@unerg.edu.ve', 'clave-mala-1');
    await submit('Iniciar sesión');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('El correo o la contraseña no son correctos.')).toBeTruthy();
  });
});
