// "Unirme a una institución" of screen 22 (CU-35 steps 3-6). With the 8 characters of an institution its name and type
// show before joining, like the section of screen 5, and the person chooses to enter as student or as teacher. A
// 6-character code is of a section: screen 5 opens with it.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { FieldError } from '../../components/form/FieldError';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import type { InstitutionType } from '../../services/api/client';
import type { InstitutionPreview, JoinOutcome, JoinRole } from '../../services/api/onboarding';
import { colors, fonts, radius } from '../../theme';
import {
  CODE_ALPHABET_ERROR,
  CODE_LENGTH_ERROR,
  INSTITUTION_CODE_LENGTH,
  INSTITUTION_OUTCOME_MESSAGES,
  isValidCodeAlphabet,
  joinErrorMessage,
  normalizeCode,
  SECTION_CODE_LENGTH,
} from '../onboarding/joinCode';

export const INSTITUTION_TYPE_LABELS: Record<InstitutionType, string> = {
  university: 'Universidad',
  institute: 'Instituto',
  course: 'Curso',
};

const ROLES: { value: JoinRole; title: string; description: string }[] = [
  { value: 'student', title: 'Como estudiante', description: 'Luego te unes a tu sección con su código' },
  { value: 'teacher', title: 'Como profesor', description: 'La institución confirma tu rol' },
];

const STATUS: Record<JoinOutcome, string> = {
  active: 'Entras de inmediato',
  pending: 'Tu solicitud queda por confirmar',
  already: 'Ya entraste o ya lo pediste con este rol',
};

type Props = {
  label: string;
  /** Code that another screen already has. */
  initialCode?: string;
  /** Role chosen until the person picks another one: the one of the signup. */
  initialRole: JoinRole;
  onPreview: (code: string, role: JoinRole) => Promise<InstitutionPreview>;
  onJoin: (code: string, role: JoinRole) => Promise<JoinOutcome>;
  onSectionCode: (code: string) => void;
};

export function JoinInstitution({ label, initialCode, initialRole, onPreview, onJoin, onSectionCode }: Props) {
  const [code, setCode] = useState('');
  const [role, setRole] = useState(initialRole);
  const [preview, setPreview] = useState<InstitutionPreview | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLargeLetter = useWindowDimensions().fontScale > 1.3;
  // Only the answer for the code and the role on screen counts.
  const latest = useRef('');

  const clearMessages = () => {
    setCodeError(null);
    setFormError(null);
    setInfo(null);
  };
  const showError = (err: unknown) => {
    const message = joinErrorMessage(err);
    setCodeError(message.code ?? null);
    setFormError(message.form ?? null);
  };

  const loadPreview = async (value: string, asRole: JoinRole) => {
    const asked = `${value} ${asRole}`;
    latest.current = asked;
    setBusy(true);
    try {
      const found = await onPreview(value, asRole);
      if (latest.current === asked) setPreview(found);
    } catch (err) {
      if (latest.current !== asked) return;
      setPreview(null);
      showError(err);
    } finally {
      if (latest.current === asked) setBusy(false);
    }
  };

  const changeCode = (text: string) => {
    const next = normalizeCode(text);
    // The same code written again (a space, a dash) changes nothing.
    if (next === code) return;
    latest.current = '';
    setBusy(false);
    setCode(next);
    setPreview(null);
    clearMessages();
    if (next.length === INSTITUTION_CODE_LENGTH && isValidCodeAlphabet(next)) void loadPreview(next, role);
  };

  useEffect(() => {
    if (initialCode) changeCode(initialCode);
    // Only the code the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const changeRole = (next: JoinRole) => {
    if (next === role) return;
    setRole(next);
    clearMessages();
    void loadPreview(code, next);
  };

  const submit = async () => {
    if (busy) return;
    clearMessages();
    if (!isValidCodeAlphabet(code)) return setCodeError(CODE_ALPHABET_ERROR);
    if (code.length === SECTION_CODE_LENGTH) return onSectionCode(code);
    if (code.length !== INSTITUTION_CODE_LENGTH) return setCodeError(CODE_LENGTH_ERROR);
    // Nobody joins without having seen which institution it is.
    if (!preview) return loadPreview(code, role);
    setBusy(true);
    try {
      const outcome = await onJoin(code, role);
      setInfo(INSTITUTION_OUTCOME_MESSAGES[outcome]);
      setCode('');
      setPreview(null);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.box}>
        <Text style={styles.label} nativeID="institution-code-label">
          {label}
        </Text>
        <View style={isLargeLetter ? styles.stacked : styles.row}>
          <TextInput
            accessibilityLabel={label}
            accessibilityHint={codeError ?? undefined}
            aria-labelledby="institution-code-label"
            aria-invalid={!!codeError}
            value={code}
            onChangeText={changeCode}
            placeholder="K7M2P9QA"
            placeholderTextColor={colors.textSecondaryOnDark}
            selectionColor={colors.amber}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            onSubmitEditing={preview ? undefined : submit}
            style={[styles.input, !isLargeLetter && styles.beside, codeError ? styles.inputError : null]}
          />
          {preview ? null : <Button3D label="Unirme" size="secondary" onPress={submit} disabled={busy} />}
        </View>
        <FieldError message={codeError ?? undefined} />
        <Text style={styles.help}>
          {initialRole === 'teacher'
            ? 'Pide el código de 8 caracteres a la institución. El código de una sección, de 6, es para sus estudiantes: con él entras como estudiante.'
            : 'Pide el código de 8 caracteres a la institución. Si te unes con el código de una sección, quedas en su institución automáticamente.'}
        </Text>
      </View>

      {preview ? (
        <>
          <Card3D>
            <View style={styles.card} accessibilityLiveRegion="polite">
              <Text style={styles.type}>{INSTITUTION_TYPE_LABELS[preview.type]}</Text>
              <Text style={styles.name}>{preview.name}</Text>
              <Text style={[styles.status, preview.outcome === 'active' && styles.statusActive]}>{STATUS[preview.outcome]}</Text>
            </View>
          </Card3D>
          <View accessibilityRole="radiogroup" accessibilityLabel="¿Cómo entras?" style={styles.roles}>
            <Text style={styles.label}>¿Cómo entras?</Text>
            {ROLES.map((r) => (
              <OptionRow
                key={r.value}
                title={r.title}
                description={r.description}
                selected={role === r.value}
                disabled={busy}
                onPress={() => changeRole(r.value)}
              />
            ))}
          </View>
          <Button3D label="Unirme" onPress={submit} disabled={busy || preview.outcome === 'already'} />
        </>
      ) : null}

      {info ? <Notice message={info} /> : null}
      {formError ? <Notice tone="error" message={formError} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, padding: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  label: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnDark },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // With a large letter the 8 characters need the whole width.
  stacked: { gap: 10 },
  beside: { flex: 1, minWidth: 0 },
  input: {
    minHeight: 48,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    backgroundColor: colors.appBackground,
    paddingHorizontal: 14,
    fontFamily: fonts.displaySemi,
    fontSize: 18,
    letterSpacing: 1,
    color: colors.textOnDark,
  },
  inputError: { borderColor: colors.amber },
  help: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnDark },
  card: { gap: 8 },
  type: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.tealText },
  name: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: colors.textOnLight },
  status: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnLight },
  statusActive: { color: colors.tealText },
  roles: { gap: 8 },
});
