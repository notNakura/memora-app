// Password recovery opened from "¿Olvidaste tu contraseña?" (CU-01 1b, RF-36). Step 1 asks for the code,
// step 2 takes the code and the new password. It has no mockup: it follows the look of screens 01 and 02.
// Ajustes uses it too, to change the password of the account that is open (screen 23).
// No text tells whether the email has an account. The code and the password live only in this component.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { TextField } from '../../components/form/TextField';
import { IconButton3D } from '../../components/IconButton3D';
import { ChevronLeftIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import { ApiError } from '../../services/api/client';
import { colors, fonts, spacing, typography } from '../../theme';
import {
  CODE_INCOMPLETE,
  CODE_LENGTH,
  CodeField,
  EnvelopeIllustration,
  formatSeconds,
  RESEND_COOLDOWN_SECONDS,
  useCountdown,
} from './codeParts';
import { validateAccess, validateEmail, type FieldErrors } from './validation';

const UNEXPECTED = 'Ocurrió un error inesperado. Intenta de nuevo.';
const PASSWORD_RULE = 'Usa al menos 8 caracteres.';
export const CODE_SENT = 'Si hay una cuenta verificada con ese correo, te enviamos un código.';

type Props = {
  /** Opened from Ajustes: the email is the one of the account, and it cannot be changed here. */
  ownAccount?: boolean;
  initialEmail?: string;
  onRequestCode: (email: string) => Promise<void>;
  /** Changes the password and signs in. Rejects only when the password did not change. */
  onReset: (email: string, code: string, password: string) => Promise<void>;
  /** Back to Ingreso (01) with the email written here. */
  onExit: (email: string) => void;
};

export function RecoverPasswordScreen({ ownAccount = false, initialEmail = '', onRequestCode, onReset, onExit }: Props) {
  const [step, setStep] = useState<'email' | 'password'>('email');
  const [email, setEmail] = useState(initialEmail);
  /** Email the last code was asked for, or null when the person already had one (sent by an administrator). */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [secondsLeft, waitBeforeResend] = useCountdown(0);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const address = email.trim();
  const codeSent = ownAccount ? 'Te enviamos un código.' : CODE_SENT;

  const clearMessages = () => {
    setErrors({});
    setFormError(null);
  };

  const openPasswordStep = () => {
    clearMessages();
    setCode('');
    setPassword('');
    setStep('password');
  };

  const goBack = () => {
    if (step === 'email') return onExit(address);
    clearMessages();
    setStep('email');
  };

  // The Android back button does the same as the one on the screen instead of closing the application.
  const back = useRef(goBack);
  back.current = goBack;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back.current();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const showFailure = (err: unknown) => {
    if (!(err instanceof ApiError)) return setFormError(UNEXPECTED);
    if (err.code === 'CODE_INVALID') {
      setCode('');
      setErrors({ code: err.message });
    } else {
      setErrors(err.fields);
      // On step 2 the email is not a field, so its message goes in the notice.
      setFormError(step === 'password' && err.fields.email ? err.fields.email : err.message);
    }
  };

  const requestCode = async () => {
    if (busy) return;
    const found = validateEmail(email);
    clearMessages();
    if (found.email) return setErrors(found);
    // The server would not send another code yet, and the one already sent still works.
    if (step === 'email' && sentTo === address && secondsLeft > 0) return openPasswordStep();
    setBusy(true);
    try {
      await onRequestCode(address);
      setSentTo(address);
      waitBeforeResend(RESEND_COOLDOWN_SECONDS);
      if (step === 'email') openPasswordStep();
      else setCode('');
      AccessibilityInfo.announceForAccessibility(codeSent);
    } catch (err) {
      // Too many codes asked: the wait is on the message, and on step 2 also on the countdown.
      if (step === 'password' && err instanceof ApiError && err.retryAfter) waitBeforeResend(err.retryAfter);
      showFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const skipToCode = () => {
    if (busy) return;
    const found = validateEmail(email);
    if (found.email) return setErrors(found);
    if (sentTo !== address) {
      setSentTo(null);
      waitBeforeResend(0);
    }
    openPasswordStep();
  };

  const save = async () => {
    if (busy) return;
    const found = validateAccess(email, password);
    if (code.length < CODE_LENGTH) found.code = CODE_INCOMPLETE;
    clearMessages();
    if (Object.keys(found).length > 0) return setErrors(found);
    setBusy(true);
    try {
      await onReset(address, code, password);
    } catch (err) {
      showFailure(err);
    } finally {
      setBusy(false);
    }
  };

  const onEmailStep = step === 'email';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* Edge to edge, Android no longer resizes the window for the keyboard: both platforms need the padding. */}
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <IconButton3D accessibilityLabel={onEmailStep ? (ownAccount ? 'Volver' : 'Volver a Ingreso') : 'Volver al paso 1'} onPress={goBack}>
              <ChevronLeftIcon color={colors.textOnDark} />
            </IconButton3D>
            <View style={styles.titles}>
              <Text accessibilityRole="header" style={styles.title}>
                {onEmailStep ? (ownAccount ? 'Cambia tu contraseña' : 'Recupera tu contraseña') : 'Elige una contraseña nueva'}
              </Text>
              <Text style={typography.secondary}>{ownAccount ? 'Cambiar' : 'Recuperar'} contraseña · paso {onEmailStep ? 1 : 2} de 2</Text>
            </View>
          </View>

          {onEmailStep ? (
            <>
              {ownAccount ? (
                <Text style={styles.lead}>
                  Para elegir una contraseña nueva, te enviaremos un código de 6 dígitos a{' '}
                  <Text style={styles.leadEmail}>{address}</Text>.
                </Text>
              ) : (
                <>
                  <Text style={styles.lead}>
                    Escribe el correo de tu cuenta. Te enviaremos un código de 6 dígitos para elegir una contraseña nueva.
                  </Text>
                  <TextField
                    label="Correo electrónico"
                    value={email}
                    onChangeText={setEmail}
                    error={errors.email}
                    placeholder="luis.perez@gmail.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    textContentType="emailAddress"
                    onSubmitEditing={requestCode}
                  />
                </>
              )}
              <TextLink
                label="Ya tengo un código"
                tone="primary"
                accessibilityHint="Pasa al paso 2 sin pedir otro código"
                onPress={skipToCode}
                style={styles.alignStart}
              />
            </>
          ) : (
            <>
              <Text style={styles.lead}>
                {sentTo ? `${codeSent} Vence en 15 minutos. Correo: ` : 'Escribe el código que llegó a '}
                <Text style={styles.leadEmail}>{address}</Text>
                {sentTo ? '' : '.'}
              </Text>
              <CodeField value={code} onChange={setCode} error={errors.code ?? null} onSubmit={save} />
              <View style={styles.links}>
                {secondsLeft > 0 ? (
                  <Text style={styles.countdown} accessibilityLiveRegion="none">
                    Pedir otro código en {formatSeconds(secondsLeft)}
                  </Text>
                ) : (
                  <TextLink label="Pedir otro código" tone="primary" onPress={requestCode} />
                )}
                {ownAccount ? null : <TextLink label="Cambiar correo" tone="primary" onPress={goBack} />}
              </View>
              <View style={styles.password}>
                <TextField
                  label="Contraseña nueva"
                  value={password}
                  onChangeText={setPassword}
                  error={errors.password}
                  accessibilityHint={errors.password ?? PASSWORD_RULE}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  onSubmitEditing={save}
                />
                {errors.password ? null : <Text style={typography.secondary}>{PASSWORD_RULE}</Text>}
              </View>
            </>
          )}

          <View style={styles.footer}>
            {onEmailStep ? (
              <View style={styles.illustration}>
                <EnvelopeIllustration />
              </View>
            ) : null}
            {formError ? <Notice tone="error" message={formError} /> : null}
            {onEmailStep ? (
              <Button3D label={busy ? 'Enviando código…' : 'Enviar código'} onPress={requestCode} disabled={busy} />
            ) : (
              <Button3D label={busy ? 'Guardando…' : 'Guardar contraseña'} onPress={save} disabled={busy} />
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 22 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  titles: { flex: 1 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.textOnDark },
  lead: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.textSecondaryOnDark },
  leadEmail: { fontFamily: fonts.bodySemi, color: colors.textOnDark },
  // Wraps with a large system font.
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12 },
  countdown: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  password: { gap: 6 },
  alignStart: { alignSelf: 'flex-start' },
  footer: { marginTop: 'auto', gap: 16 },
  illustration: { alignItems: 'center' },
});
