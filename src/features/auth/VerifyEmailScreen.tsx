// Pantalla 02 · Verifica tu correo, paso 2 de 3 (CU-01, RF-01, RF-68).
// Visual reference: design/pantallas_png/02_Verifica_tu_correo.png
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { IconButton3D } from '../../components/IconButton3D';
import { ChevronLeftIcon, ShieldCheckIcon } from '../../components/icons';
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

const UNEXPECTED = 'Ocurrió un error inesperado. Intenta de nuevo.';

const attemptsText = (n: number) => (n === 1 ? 'Te queda 1 intento.' : `Te quedan ${n} intentos.`);

type Props = {
  email: string;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  /** Signs out and returns to step 1 with the email filled in. */
  onChangeEmail: () => void;
};

export function VerifyEmailScreen({ email, onVerify, onResend, onChangeEmail }: Props) {
  const [code, setCode] = useState('');
  const [secondsLeft, waitBeforeResend] = useCountdown(RESEND_COOLDOWN_SECONDS);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async (value: string) => {
    setFormError(null);
    setInfo(null);
    if (value.length < CODE_LENGTH) {
      setCodeError(CODE_INCOMPLETE);
      return;
    }
    setCodeError(null);
    setBusy(true);
    try {
      await onVerify(value);
    } catch (err) {
      setCode('');
      if (err instanceof ApiError && err.code === 'CODE_INVALID') {
        setCodeError(err.attemptsLeft != null ? `${err.message} ${attemptsText(err.attemptsLeft)}` : err.message);
      } else if (err instanceof ApiError && err.code === 'CODE_EXPIRED') {
        // The server message already asks for a new code; fall back only when it sent none.
        setCodeError(err.message || 'Pide un código nuevo.');
        waitBeforeResend(0);
      } else {
        setFormError(err instanceof ApiError ? err.message : UNEXPECTED);
      }
    } finally {
      setBusy(false);
    }
  };

  const changeCode = (digits: string) => {
    setCode(digits);
    if (digits.length === CODE_LENGTH && !busy) verify(digits);
  };

  const resend = async () => {
    setFormError(null);
    setInfo(null);
    try {
      await onResend();
      setCodeError(null);
      setCode('');
      waitBeforeResend(RESEND_COOLDOWN_SECONDS);
      setInfo(`Te enviamos un código nuevo a ${email}.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESEND_TOO_SOON') {
        waitBeforeResend(err.retryAfter ?? RESEND_COOLDOWN_SECONDS);
      }
      setFormError(err instanceof ApiError ? err.message : UNEXPECTED);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <IconButton3D accessibilityLabel="Volver al paso 1" onPress={onChangeEmail}>
            <ChevronLeftIcon color={colors.textOnDark} />
          </IconButton3D>
          <View style={styles.titles}>
            <Text accessibilityRole="header" style={styles.title}>
              Verifica tu correo
            </Text>
            <Text style={typography.secondary}>Crear cuenta · paso 2 de 3</Text>
          </View>
        </View>

        <Text style={styles.lead}>
          Enviamos un código de 6 dígitos a <Text style={styles.leadEmail}>{email}</Text>. Vence en 15 minutos.
        </Text>

        <CodeField value={code} onChange={changeCode} error={codeError} onSubmit={() => verify(code)} />

        <View style={styles.links}>
          {secondsLeft > 0 ? (
            <Text style={styles.countdown} accessibilityLiveRegion="none">
              Reenviar código en {formatSeconds(secondsLeft)}
            </Text>
          ) : (
            <TextLink label="Reenviar código" tone="primary" onPress={resend} />
          )}
          <TextLink label="Cambiar correo" tone="primary" onPress={onChangeEmail} />
        </View>

        <Notice
          message="Lo pedimos para que nadie más pueda usar tu correo, tus datos ni tu lugar en una sección."
          icon={<ShieldCheckIcon color={colors.textOnLight} />}
        />

        <View style={styles.footer}>
          <View style={styles.illustration}>
            <EnvelopeIllustration />
          </View>
          {info ? <Notice message={info} /> : null}
          {formError ? <Notice tone="error" message={formError} /> : null}
          <Button3D label={busy ? 'Verificando…' : 'Verificar'} onPress={() => verify(code)} disabled={busy} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 22 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  titles: { flexShrink: 1 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.textOnDark },
  lead: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.textSecondaryOnDark },
  leadEmail: { fontFamily: fonts.bodySemi, color: colors.textOnDark },
  links: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  countdown: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  footer: { marginTop: 'auto', gap: 16 },
  illustration: { alignItems: 'center' },
});
