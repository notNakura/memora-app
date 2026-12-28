// Pieces of the screens that ask for a 6-digit code sent by email: Verifica tu correo (02) and the
// password recovery opened from Ingreso (01).
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { FieldError } from '../../components/form/FieldError';
import { colors, fonts, radius, typography } from '../../theme';

export const CODE_LENGTH = 6;
/** Seconds before a new code can be requested (the server enforces it). */
export const RESEND_COOLDOWN_SECONDS = 60;
export const CODE_INCOMPLETE = 'Escribe los 6 dígitos del código.';

export const formatSeconds = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;

/** Seconds left and how to restart them. Counts from a deadline, so a late timer never makes it drift. */
export function useCountdown(initialSeconds: number): [number, (seconds: number) => void] {
  const [endsAt, setEndsAt] = useState(() => Date.now() + initialSeconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  const secondsLeft = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const restart = (seconds: number) => {
    const current = Date.now();
    setNow(current);
    setEndsAt(current + seconds * 1000);
  };

  const counting = secondsLeft > 0;
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  return [secondsLeft, restart];
}

type CodeFieldProps = {
  value: string;
  /** Receives only digits, at most six. */
  onChange: (digits: string) => void;
  error: string | null;
  onSubmit: () => void;
};

export function CodeField({ value, onChange, error, onSubmit }: CodeFieldProps) {
  return (
    <View style={styles.group}>
      <Text style={typography.label} nativeID="code-label">
        Código de verificación
      </Text>
      <View>
        <View style={styles.boxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <View key={i} testID="code-box" style={styles.box}>
              <Text style={styles.digit}>{value[i] ?? ''}</Text>
            </View>
          ))}
        </View>
        {/* One real input over the six boxes: autofill of the SMS/email code and paste work as usual. */}
        <TextInput
          accessibilityLabel="Código de verificación"
          accessibilityHint={error ?? 'Seis dígitos'}
          aria-labelledby="code-label"
          aria-invalid={!!error}
          value={value}
          onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          caretHidden
          selectionColor="transparent"
          style={styles.hiddenInput}
          onSubmitEditing={onSubmit}
        />
      </View>
      <FieldError message={error ?? undefined} />
    </View>
  );
}

/** Envelope with a check, copied from design/pantallas_html/02_Verifica_tu_correo.html. Decorative. */
export function EnvelopeIllustration() {
  return (
    // aria-hidden works on native and web; the iOS/Android-only props leak to the DOM through react-native-svg.
    <Svg width={120} height={104} viewBox="0 0 120 104" aria-hidden>
      <Rect x="10" y="22" width="100" height="70" rx="14" fill={colors.surface} stroke={colors.inputBorder} strokeWidth={3} />
      <Path d="M14 30l46 32 46-32" fill="none" stroke={colors.amber} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="98" cy="22" r="16" fill={colors.amber} />
      <Path d="M91 22l5 5 9-10" fill="none" stroke={colors.appBackground} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  boxes: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    minWidth: 0,
    height: 60,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.amber,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { fontFamily: fonts.displaySemi, fontSize: 26, color: colors.textOnDark },
  hiddenInput: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: 0.02, color: 'transparent', fontSize: 1 },
});
