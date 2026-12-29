// Pantalla 05 · Unirse a una sección (RF-04, RF-60, RF-63, RF-65, RF-67, CU-35).
// The preview loads with the 6 characters of a section and "Unirme" confirms; the 8 of an institution open screen 22. The QR
// (QrScanner) and an invitation link (InvitationRunner) only fill the code in. Pending requests are listed with "Por confirmar".
// Visual reference: design/pantallas_png/05_Unirse_a_una_seccion.png
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { FieldError } from '../../components/form/FieldError';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import type { User } from '../../services/api/client';
import type { JoinOutcome, SectionPreview } from '../../services/api/onboarding';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import {
  CODE_ALPHABET_ERROR,
  CODE_LENGTH_ERROR,
  INSTITUTION_CODE_LENGTH,
  isValidCodeAlphabet,
  joinErrorMessage,
  normalizeCode,
  SECTION_CODE_LENGTH,
  SECTION_OUTCOME_MESSAGES,
} from '../onboarding/joinCode';
import { PendingList } from '../onboarding/PendingList';
import { pendingRequests } from '../onboarding/pendingRequests';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { QrScanner } from './QrScanner';

const FIELD_LABEL = 'Código de tu sección o institución';
export const INSTITUTION_CODE_HINT = 'Este código es de una institución. Toca Unirme para verla y elegir cómo entras.';

export const AS_STUDENT =
  'Con este código entrarás como estudiante. Para entrar como profesor, usa el código de 8 caracteres de tu institución.';

/**
 * Wait after the 6th character typed by hand: with an institution code two more are coming, and asking for its first 6
 * would count as a failed attempt (five block the person for 15 minutes).
 */
export const TYPING_PAUSE_MS = 700;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Props = {
  user: User;
  /** Code that another screen already has (6 characters typed on screen 22). */
  initialCode?: string;
  onPreview: (code: string) => Promise<SectionPreview>;
  onJoin: (code: string) => Promise<JoinOutcome>;
  onOpenInstitutions: () => void;
  /** «Actualizar» of the requests waiting. */
  onCheckRequests: () => Promise<boolean>;
  /** They are, or said they are, a teacher: a section code would make them its student. */
  isTeacher: boolean;
  /** An 8-character code belongs to an institution: screen 22 opens with it. */
  onInstitutionCode: (code: string) => void;
  /** Only while the person has no other screen to do it from (Ajustes y cuenta needs an active membership). */
  onSignOut?: () => void;
  /** Only when the screen was opened from another one. */
  onBack?: () => void;
  onJoined?: (outcome: JoinOutcome) => void;
};

export function JoinSectionScreen(props: Props) {
  const { user, initialCode, onPreview, onJoin, onOpenInstitutions, onCheckRequests, isTeacher, onInstitutionCode, onSignOut, onBack, onJoined } = props;
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<SectionPreview | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  // Only the answer for the code on screen counts when the person keeps typing.
  const latest = useRef('');
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(typing.current), []);
  const isLargeLetter = useWindowDimensions().fontScale > 1.3;

  const loadPreview = async (value: string) => {
    latest.current = value;
    try {
      const found = await onPreview(value);
      if (latest.current === value) setPreview(found);
    } catch (err) {
      if (latest.current !== value) return;
      const message = joinErrorMessage(err);
      setCodeError(message.code ?? null);
      setFormError(message.form ?? null);
    }
  };

  const changeCode = (text: string) => {
    const next = normalizeCode(text);
    const isTyped = Math.abs(next.length - code.length) === 1;
    clearTimeout(typing.current);
    latest.current = next;
    setCode(next);
    setPreview(null);
    setCodeError(null);
    setFormError(null);
    setInfo(null);
    if (!isValidCodeAlphabet(next)) {
      setCodeError(CODE_ALPHABET_ERROR);
      return;
    }
    if (next.length !== SECTION_CODE_LENGTH) return;
    if (isTyped) typing.current = setTimeout(() => void loadPreview(next), TYPING_PAUSE_MS);
    else void loadPreview(next);
  };

  useEffect(() => {
    if (initialCode) changeCode(initialCode);
    // Only the code the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const join = async () => {
    setFormError(null);
    setInfo(null);
    if (!isValidCodeAlphabet(code)) {
      setCodeError(CODE_ALPHABET_ERROR);
      return;
    }
    if (code.length === INSTITUTION_CODE_LENGTH) return onInstitutionCode(code);
    if (code.length !== SECTION_CODE_LENGTH) {
      setCodeError(CODE_LENGTH_ERROR);
      return;
    }
    setCodeError(null);
    setBusy(true);
    try {
      const outcome = await onJoin(code);
      if (outcome === 'pending') {
        // Sent: it is in the list of requests now, and there is nothing left to do with the code.
        changeCode('');
      }
      setInfo(SECTION_OUTCOME_MESSAGES[outcome]);
      onJoined?.(outcome);
    } catch (err) {
      const message = joinErrorMessage(err);
      setCodeError(message.code ?? null);
      setFormError(message.form ?? null);
    } finally {
      setBusy(false);
    }
  };

  const pending = pendingRequests(user);
  const isInstitutionCode = code.length === INSTITUTION_CODE_LENGTH && !codeError;
  const boxCount = code.length > SECTION_CODE_LENGTH ? INSTITUTION_CODE_LENGTH : SECTION_CODE_LENGTH;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Unirme a una sección" onBack={onBack} />
        <PendingList items={pending} onRefresh={onCheckRequests} />
        <Text style={styles.lead}>
          {pending.length > 0
            ? `Si tienes el código de ${pending.every((p) => p.byInstitution) ? 'una' : 'otra'} sección, puedes enviarlo también.`
            : 'Escribe el código que te dieron, abre el enlace que te enviaron o escanea el QR que proyecta tu profesor.'}
        </Text>

        <Button3D label="Escanear código QR" size="secondary" tone="dark" disabled={busy} onPress={() => setScanning(true)} />
        {scanning ? (
          <QrScanner
            onCode={(found) => {
              setScanning(false);
              changeCode(found);
            }}
            onClose={() => setScanning(false)}
          />
        ) : null}

        <View style={styles.codeGroup}>
          <Text style={typography.label} nativeID="section-code-label">
            {FIELD_LABEL}
          </Text>
          <View>
            <View style={[styles.boxes, isLargeLetter && styles.boxesLarge]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {Array.from({ length: boxCount }, (_, i) => (
                <View key={i} testID="code-box" style={[styles.box, isLargeLetter && { flexBasis: boxCount === SECTION_CODE_LENGTH ? '30%' : '22%' }, code[i] ? styles.boxFilled : null]}>
                  <Text style={styles.char}>{code[i] ?? ''}</Text>
                </View>
              ))}
            </View>
            {/* One real input over the boxes, like screen 02: paste and the keyboard work as usual. */}
            <TextInput
              accessibilityLabel={FIELD_LABEL}
              accessibilityHint={codeError ?? 'Seis caracteres si es de una sección y ocho si es de una institución: números del 2 al 9 y letras sin I ni O'}
              aria-labelledby="section-code-label"
              aria-invalid={!!codeError}
              value={code}
              onChangeText={changeCode}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              caretHidden
              selectionColor="transparent"
              style={styles.hiddenInput}
              onSubmitEditing={join}
            />
          </View>
          <FieldError message={codeError ?? undefined} />
          <View accessibilityLiveRegion="polite">
            {isInstitutionCode ? <Text style={typography.secondary}>{INSTITUTION_CODE_HINT}</Text> : null}
          </View>
        </View>

        {preview ? <PreviewCard preview={preview} user={user} /> : null}
        {preview && isTeacher && preview.outcome !== 'already' ? <Notice message={AS_STUDENT} /> : null}

        {pending.length === 0 && code === '' ? (
          <View style={styles.noCode}>
            <Text accessibilityRole="header" style={typography.bodyStrong}>
              ¿No tienes un código?
            </Text>
            <Text style={typography.secondary}>
              Pídeselo a tu profesor: cada sección tiene el suyo. Con él verás aquí los mazos de la sección, tu repaso de cada
              día y las evaluaciones.
            </Text>
          </View>
        ) : null}

        <View style={styles.footer}>
          {info ? <Notice message={info} /> : null}
          {formError ? <Notice tone="error" message={formError} /> : null}
          <Button3D label="Unirme" onPress={join} disabled={busy} />
          <View style={styles.links}>
            <TextLink label="Mis instituciones" tone="primary" onPress={onOpenInstitutions} />
            {onSignOut ? <TextLink label="Cerrar sesión" onPress={onSignOut} /> : null}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function statusLine(preview: SectionPreview, user: User): string {
  if (preview.outcome === 'pending') return 'Tu solicitud queda por confirmar';
  if (preview.outcome === 'already') return 'Ya estás en esta sección';
  const onRoster = (user.enrollments ?? []).some(
    (e) => e.status === 'invited' && e.subjectName === preview.subjectName && e.sectionName === preview.sectionName,
  );
  return onRoster ? 'Estás en la lista de inscritos: entras de inmediato' : 'Entras de inmediato';
}

function PreviewCard({ preview, user }: { preview: SectionPreview; user: User }) {
  const place = preview.areaName ? `${preview.institutionName} · ${preview.areaName}` : preview.institutionName;
  const section = preview.termName ? `${preview.sectionName} · Lapso ${preview.termName}` : preview.sectionName;
  const counts = `${plural(preview.deckCount, 'mazo asignado', 'mazos asignados')} · ${plural(
    preview.assessmentCount,
    'evaluación programada',
    'evaluaciones programadas',
  )}`;
  return (
    <Card3D>
      <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.place}>{place}</Text>
        <Text style={styles.subject}>{preview.subjectName}</Text>
        <View style={styles.details}>
          <Text style={styles.detail}>{section}</Text>
          {preview.teacherName ? <Text style={styles.detail}>Docente: {preview.teacherName}</Text> : null}
          <Text style={styles.detail}>{counts}</Text>
          <Text style={[styles.detail, styles.status, preview.outcome === 'pending' && styles.statusPending]}>
            {statusLine(preview, user)}
          </Text>
        </View>
      </View>
    </Card3D>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 20 },
  lead: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.textSecondaryOnDark },
  codeGroup: { gap: 10 },
  boxes: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Rows of three (section) or four (institution): the letters keep their size without leaving their box.
  boxesLarge: { flexWrap: 'wrap' },
  boxFilled: { borderColor: colors.amber },
  char: { fontFamily: fonts.displaySemi, fontSize: 26, color: colors.textOnDark },
  hiddenInput: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: 0.02, color: 'transparent', fontSize: 1 },
  card: { gap: 14 },
  place: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.tealText },
  subject: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: colors.textOnLight },
  details: { gap: 6 },
  detail: { fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: colors.textSecondaryOnLight },
  status: { fontFamily: fonts.bodySemi, color: colors.tealText },
  statusPending: { color: colors.textOnLight },
  noCode: { gap: 6, padding: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 28 },
  footer: { marginTop: 'auto', gap: 12 },
});
