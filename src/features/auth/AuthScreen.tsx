// Pantalla 01 · Ingreso y registro con rol, paso 1 de 3 (CU-01, RF-01, RF-36).
// Visual reference: design/pantallas_png/01_Ingreso_y_registro_con_rol.png
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, Text, useWindowDimensions, View, type TextInputInstance, type ViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { TextField } from '../../components/form/TextField';
import { useKeepInView } from '../../components/form/useKeepInView';
import { Memo } from '../../components/Memo';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { TabSwitch } from '../../components/TabSwitch';
import { TextLink } from '../../components/TextLink';
import { ApiError } from '../../services/api/client';
import type { SignupChoice } from '../../services/signupChoiceStore';
import { colors, fonts, spacing, typography } from '../../theme';
import { PASSWORD_RULE, validateNewPassword, validateSignIn, type FieldErrors } from './validation';

export type AuthMode = 'login' | 'register';

const UNEXPECTED = 'Ocurrió un error inesperado. Intenta de nuevo.';

const USES: { value: SignupChoice; title: string; description: string }[] = [
  { value: 'student', title: 'Soy estudiante', description: 'Luego te unes a tu sección con su código' },
  { value: 'teacher', title: 'Soy profesor', description: 'Luego te unes a tu institución y ella confirma tu rol' },
  { value: 'institution', title: 'Coordino una institución', description: 'Luego registras tu universidad o curso' },
];

type Props = {
  initialMode?: AuthMode;
  /** Prefilled after "Cambiar correo" on screen 02 and after recovering the password. */
  initialEmail?: string | null;
  /** What they had chosen before "Cambiar correo". */
  initialChoice?: SignupChoice | null;
  /** Shown on Iniciar sesión, e.g. the password was just changed. */
  notice?: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
  onRegister: (email: string, password: string, choice: SignupChoice) => Promise<void>;
  /** Receives the email already written, so the recovery starts with it. */
  onForgotPassword: (email: string) => void;
};

export function AuthScreen({
  initialMode = 'register',
  initialEmail,
  initialChoice,
  notice,
  onSignIn,
  onRegister,
  onForgotPassword,
}: Props) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [choice, setChoice] = useState<SignupChoice>(initialChoice ?? 'student');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const isRegister = mode === 'register';
  /** The fields matter more than a big Memo. */
  const isLargeLetter = useWindowDimensions().fontScale > 1.3;

  const { content, scrollProps, fieldProps, reveal } = useKeepInView();
  const emailGroup = useRef<ViewInstance>(null);
  const passwordGroup = useRef<ViewInstance>(null);
  const noticeBox = useRef<ViewInstance>(null);
  const emailInput = useRef<TextInputInstance>(null);
  const passwordInput = useRef<TextInputInstance>(null);

  // The button is always in sight, but what the server answered may be above, out of the screen.
  useEffect(() => {
    if (formError) reveal(noticeBox);
    else if (emailTaken) reveal(emailGroup);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formError, emailTaken]);

  const clearMessages = () => {
    setErrors({});
    setFormError(null);
    setEmailTaken(false);
  };

  const changeMode = (next: AuthMode) => {
    // While the server answers, its answer is for the form that asked.
    if (busy || next === mode) return;
    setMode(next);
    setPassword('');
    clearMessages();
  };

  const submit = async () => {
    if (busy) return;
    clearMessages();
    const found = isRegister ? validateNewPassword(email, password) : validateSignIn(email, password);
    if (found.email || found.password) {
      setErrors(found);
      (found.email ? emailInput : passwordInput).current?.focus();
      return;
    }
    setBusy(true);
    try {
      if (isRegister) await onRegister(email.trim(), password, choice);
      else await onSignIn(email.trim(), password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        // CU-01 6a: the email belongs to a verified account → offer to sign in or recover the password.
        setErrors({ email: err.fields.email ?? err.message });
        setEmailTaken(true);
      } else if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError(UNEXPECTED);
      }
    } finally {
      setBusy(false);
    }
  };

  const forgotPassword = (
    <TextLink
      label="¿Olvidaste tu contraseña?"
      onPress={() => onForgotPassword(email.trim())}
      style={isRegister ? styles.alignStart : styles.alignEnd}
    />
  );
  const submitLabel = isRegister ? (busy ? 'Enviando código…' : 'Crear cuenta') : busy ? 'Entrando…' : 'Iniciar sesión';
  const message = formError ?? (isRegister ? null : notice);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* Edge to edge, Android no longer resizes the window for the keyboard: both platforms need the padding. */}
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView {...scrollProps} style={styles.flex} keyboardShouldPersistTaps="handled">
          <View ref={content} style={styles.content}>
            <Text style={styles.brand}>memora</Text>

            <TabSwitch<AuthMode>
              accessibilityLabel="Acceso"
              tabs={[
                { key: 'login', label: 'Iniciar sesión' },
                { key: 'register', label: 'Crear cuenta' },
              ]}
              value={mode}
              onChange={changeMode}
            />

            {isRegister ? (
              <View style={styles.registerIntro}>
                <View style={styles.flex}>
                  <Text accessibilityRole="header" style={styles.title}>
                    Crea tu cuenta
                  </Text>
                  <Text style={typography.secondary}>Para usar Memora por primera vez.</Text>
                  <Text style={typography.secondary}>Paso 1 de 3 · luego confirmas tu correo</Text>
                </View>
                <Memo pose="hello" size={64} />
              </View>
            ) : (
              <View style={styles.loginIntro}>
                <Memo pose="hello" size={isLargeLetter ? 76 : 132} />
                <Text accessibilityRole="header" style={[styles.title, styles.centered]}>
                  Hola de nuevo
                </Text>
                <Text style={[typography.secondary, styles.centered]}>Entra con la cuenta que ya tienes y sigue repasando.</Text>
              </View>
            )}

            {message ? (
              <View ref={noticeBox} collapsable={false}>
                <Notice tone={formError ? 'error' : 'info'} message={message} />
              </View>
            ) : null}

            <View style={styles.fields}>
              <View ref={emailGroup} collapsable={false}>
                <TextField
                  ref={emailInput}
                  label="Correo electrónico"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    setErrors(({ email: _fixed, ...rest }) => rest);
                    setEmailTaken(false);
                  }}
                  error={errors.email}
                  placeholder="tu.correo@ejemplo.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => passwordInput.current?.focus()}
                  {...fieldProps(emailGroup)}
                />
                {isRegister && emailTaken ? (
                  <View style={styles.takenLinks}>
                    <TextLink label="Iniciar sesión con este correo" tone="primary" onPress={() => changeMode('login')} />
                    {forgotPassword}
                  </View>
                ) : null}
              </View>
              <View ref={passwordGroup} collapsable={false}>
                <TextField
                  // Another field for each form: it starts hidden again.
                  key={mode}
                  ref={passwordInput}
                  label="Contraseña"
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    setErrors(({ password: _fixed, ...rest }) => rest);
                  }}
                  error={errors.password}
                  hint={isRegister ? PASSWORD_RULE : undefined}
                  secureTextEntry
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  textContentType={isRegister ? 'newPassword' : 'password'}
                  returnKeyType={isRegister ? 'done' : 'go'}
                  // Creating the account still needs the choice below, which the keyboard may be covering.
                  onSubmitEditing={isRegister ? Keyboard.dismiss : submit}
                  {...fieldProps(passwordGroup)}
                />
                {isRegister ? null : forgotPassword}
              </View>
            </View>

            {isRegister ? (
              <View accessibilityRole="radiogroup" accessibilityLabel="¿Cómo usarás Memora?" style={styles.uses}>
                <Text accessibilityRole="header" style={typography.heading}>
                  ¿Cómo usarás Memora?
                </Text>
                {USES.map((use) => (
                  <OptionRow
                    key={use.value}
                    title={use.title}
                    description={use.description}
                    selected={choice === use.value}
                    onPress={() => setChoice(use.value)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Button3D
            label={submitLabel}
            accessibilityHint={isRegister ? 'Te envía un código a tu correo (paso 2 de 3)' : undefined}
            onPress={submit}
            disabled={busy}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  flex: { flex: 1 },
  content: { paddingTop: 16, paddingHorizontal: spacing.screenX, paddingBottom: 20, gap: 16 },
  brand: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, color: colors.textOnDark },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, color: colors.textOnDark },
  registerIntro: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  loginIntro: { alignItems: 'center', gap: 4, paddingVertical: 12 },
  centered: { textAlign: 'center' },
  fields: { gap: 12 },
  takenLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 },
  alignStart: { alignSelf: 'flex-start' },
  alignEnd: { alignSelf: 'flex-end' },
  uses: { gap: 10 },
  // Outside the scroll: the button stays in sight with the keyboard open.
  footer: { paddingHorizontal: spacing.screenX, paddingTop: 12, paddingBottom: 16, borderTopWidth: 1, borderTopColor: colors.surfaceEdge },
});
