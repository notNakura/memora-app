// Pantalla 23 · Ajustes y cuenta (docs/04_pantallas.md:33; RF-34, RF-35, RF-37, RF-53, RF-55, RF-56):
// daily reminder, vibration, name privacy, new cards per day,
// streak freeze, sections, help, personal data and sign out. The app has no sound effects.
// Visual reference: design/pantallas_html/23_Ajustes_y_cuenta.html
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { setVibrationEnabled } from '../../components/feedback';
import { Notice } from '../../components/Notice';
import { Surface3D } from '../../components/Surface3D';
import { ApiError, type Enrollment, type User } from '../../services/api/client';
import type { PreferencesPatch } from '../../services/api/profile';
import type { Streak } from '../../services/review';
import { colors, depth, fonts, radius, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { ReminderRow } from '../reminders/ReminderRow';
import { PersonalDataEdit, type PasswordChange, type PersonalDataChange } from './PersonalDataEdit';
import {
  DAILY_LIMIT_MAX,
  DAILY_LIMIT_MIN,
  stepDailyLimit,
  streakText,
} from './preferences';
import { LinkRow, PillButton, RowGroup, StepperRow, SwitchRow } from './SettingRows';
import { errorMessage, usePreferenceState } from './usePreferenceState';

type Props = {
  user: User;
  /** They study without an institution. */
  isAlone?: boolean;
  /** Null until the first review. */
  streak: Streak | null;
  /** Freezes tomorrow, once confirmed; the button is only shown when there is a streak to protect and a freeze to spend. */
  onFreeze?: () => void;
  onBack: () => void;
  onSavePreferences: (patch: PreferencesPatch) => Promise<void>;
  onSavePersonalData: (data: PersonalDataChange) => Promise<void>;
  password: PasswordChange;
  /**
   * Checks and sends what is pending there; it may wait for the network. Rejects, with a message, when they should not leave.
   * `anyway`: the person already knows that they have an assessment in progress on another phone.
   */
  onBeforeLeaveSection: (sectionId: number, anyway: boolean) => Promise<void>;
  onLeaveSection: (sectionId: number) => Promise<void>;
  /** Reopens the start guide (screen 4, RF-53). */
  onOpenHelp: () => void;
  onSignOut: () => void;
  /** Changes of this account not sent yet; with some, signing out first says what happens to them. */
  countUnsent?: () => Promise<number>;
};

const FREEZE_TEXT = 'Usas 1 congelación: si mañana no repasas, no pierdes la racha. Si mañana sí repasas, recuperas la congelación. No se puede deshacer.';
const PERSONAL_DATA_SAVED = 'Tus datos personales quedaron guardados.';

const sectionLabel = (e: Enrollment) => `${e.subjectName} · ${e.sectionName}`;

function sectionDetail(e: Enrollment): string | null {
  if (e.status === 'pending') return 'Esperando aprobación';
  if (e.status === 'invited') return 'Invitación pendiente';
  return e.teacherName ? `Prof. ${e.teacherName}` : null;
}

export function SettingsScreen(props: Props) {
  const { user, streak, onFreeze, onBack, onSavePreferences, onSavePersonalData, onOpenHelp, onSignOut, countUnsent } = props;
  const { preferences, save, error } = usePreferenceState(user, onSavePreferences);
  const [editingPersonalData, setEditingPersonalData] = useState(false);
  const [personalDataSaved, setPersonalDataSaved] = useState(false);
  const [confirmingFreeze, setConfirmingFreeze] = useState(false);
  const [leaving, setLeaving] = useState<Enrollment | null>(null);
  /** While it checks, the person can still change their mind; once it is asked to the server, they cannot. */
  const [leavePhase, setLeavePhase] = useState<'checking' | 'asked' | null>(null);
  /** Changes when they cancel, choose another section or close the screen: what was waiting must not go on. */
  const leaveTurn = useRef(0);
  useEffect(
    () => () => {
      leaveTurn.current += 1;
    },
    [],
  );
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveAnyway, setLeaveAnyway] = useState(false);
  /** Changes not sent when the person asked to sign out; null when it is not being confirmed. */
  const [unsent, setUnsent] = useState<number | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sections = user.enrollments ?? [];
  // The reminder is about Hoy and the reinforcement plan, which only students have.
  const isStudent = props.isAlone || user.memberships.some((m) => m.role === 'student' && m.status === 'active');
  const streakTexts = streakText(streak);
  const canFreeze = streak !== null && streak.currentDays > 0 && streak.freezesAvailable > 0 && !streak.tomorrowFrozen && onFreeze !== undefined;

  if (editingPersonalData) {
    const close = (saved: boolean) => {
      if (saved) AccessibilityInfo.announceForAccessibility(PERSONAL_DATA_SAVED);
      setPersonalDataSaved(saved);
      setEditingPersonalData(false);
    };
    return <PersonalDataEdit user={user} onSave={onSavePersonalData} password={props.password} onDone={close} />;
  }

  const changeVibration = (enabled: boolean) => {
    setVibrationEnabled(enabled);
    save({ vibrationEnabled: enabled }, () => setVibrationEnabled(!enabled));
  };

  const askToLeave = (section: Enrollment | null) => {
    if (leavePhase === 'asked') return;
    leaveTurn.current += 1;
    setLeavePhase(null);
    setLeaveError(null);
    setLeaveAnyway(false);
    setLeaving(section);
  };

  const confirmLeave = async () => {
    if (!leaving || leavePhase) return;
    const turn = ++leaveTurn.current;
    const isCurrent = () => leaveTurn.current === turn;
    setLeaveError(null);
    setLeavePhase('checking');
    try {
      await props.onBeforeLeaveSection(leaving.sectionId, leaveAnyway);
      if (!isCurrent()) return;
      setLeavePhase('asked');
      await props.onLeaveSection(leaving.sectionId);
      if (isCurrent()) setLeaving(null);
    } catch (err) {
      if (!isCurrent()) return;
      setLeaveError(errorMessage(err));
      setLeaveAnyway(err instanceof ApiError && err.code === 'ATTEMPT_ELSEWHERE');
    }
    if (isCurrent()) setLeavePhase(null);
  };

  const signOut = async () => {
    const count = countUnsent ? await countUnsent().catch(() => 0) : 0;
    if (count > 0) setUnsent(count);
    else onSignOut();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content}>
        <ScreenHeader title="Ajustes y cuenta" onBack={onBack} />

        {error ? <Notice tone="error" message={error} /> : null}
        {personalDataSaved ? <Notice message={PERSONAL_DATA_SAVED} /> : null}

        <RowGroup>
          {isStudent ? <ReminderRow preferences={preferences} save={save} /> : null}
          <SwitchRow
            title="Vibración"
            detail="Al responder y al tocar los botones principales"
            value={preferences.vibrationEnabled}
            onChange={changeVibration}
          />
          <SwitchRow
            title="Mostrar mi nombre en mazos públicos"
            detail="Si lo apagas, tus mazos no dicen quién los hizo"
            value={preferences.showNamePublicly}
            onChange={(v) => save({ showNamePublicly: v })}
          />
          <StepperRow
            title="Tarjetas nuevas por día"
            detail="Menos tarjetas, repasos más cortos"
            value={preferences.dailyNewLimit}
            min={DAILY_LIMIT_MIN}
            max={DAILY_LIMIT_MAX}
            onStep={(direction) => save({ dailyNewLimit: stepDailyLimit(preferences.dailyNewLimit, direction) })}
          />
        </RowGroup>

        <Surface3D tone="amber" depth={depth.button} radius={radius.field} faceStyle={styles.streakFace}>
          <View style={styles.streakTexts} accessible accessibilityLabel={`${streakTexts.title}. ${streakTexts.detail}`}>
            <Text style={styles.streakTitle}>{streakTexts.title}</Text>
            <Text style={styles.streakDetail}>{streakTexts.detail}</Text>
          </View>
          {canFreeze ? (
            <PillButton label="Congelar mañana" onPress={() => setConfirmingFreeze(true)} />
          ) : null}
        </Surface3D>
        {canFreeze && confirmingFreeze ? (
          <View style={styles.confirm} accessibilityLiveRegion="polite">
            <Text accessibilityRole="header" style={styles.confirmTitle}>
              {streak.reviewedToday ? '¿Congelar mañana?' : 'Todavía no has repasado hoy'}
            </Text>
            <Text style={styles.confirmBody}>{FREEZE_TEXT}</Text>
            {streak.reviewedToday ? null : (
              <Text style={styles.confirmBody}>
                Congelar mañana no cubre el día de hoy: si hoy no repasas, pierdes la racha y también gastas la congelación.
              </Text>
            )}
            <Button3D
              label={streak.reviewedToday ? 'Sí, congelar' : 'Congelar de todos modos'}
              size="secondary"
              onPress={() => {
                setConfirmingFreeze(false);
                onFreeze();
              }}
            />
            <Button3D label="Cancelar" size="secondary" tone="dark" onPress={() => setConfirmingFreeze(false)} />
          </View>
        ) : null}

        {sections.length > 0 ? (
          <View style={styles.sections}>
            <Text style={styles.sectionsTitle}>Mis secciones</Text>
            {sections.map((e) => {
              const detail = sectionDetail(e);
              return (
                <View key={e.sectionId} style={styles.sectionRow}>
                  <View style={styles.flex}>
                    <Text style={styles.sectionName}>{sectionLabel(e)}</Text>
                    {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
                  </View>
                  <PillButton
                    label="Salir"
                    variant="outline"
                    accessibilityLabel={`Salir de ${sectionLabel(e)}`}
                    onPress={() => askToLeave(e)}
                  />
                </View>
              );
            })}
            {leaving ? (
              <View style={styles.confirm} accessibilityLiveRegion="polite">
                <Text accessibilityRole="header" style={styles.confirmTitle}>
                  ¿Salir de {sectionLabel(leaving)}?
                </Text>
                <Text style={styles.confirmBody}>
                  Dejarás de ver sus mazos y evaluaciones. Para volver necesitarás el código de la sección.
                </Text>
                {leaveError ? <Notice tone="error" message={leaveError} /> : null}
                <Button3D
                  label={leavePhase ? 'Saliendo…' : leaveAnyway ? 'Salir de todos modos' : 'Salir de la sección'}
                  size="secondary"
                  disabled={leavePhase !== null}
                  onPress={confirmLeave}
                />
                <Button3D label="Cancelar" size="secondary" tone="dark" disabled={leavePhase === 'asked'} onPress={() => askToLeave(null)} />
              </View>
            ) : null}
          </View>
        ) : null}

        <RowGroup>
          <LinkRow label="Ayuda y guía de inicio" onPress={onOpenHelp} />
          <LinkRow label="Datos personales y contraseña" onPress={() => setEditingPersonalData(true)} />
        </RowGroup>

        <View style={styles.footer}>
          {unsent === null ? (
            <Button3D label="Cerrar sesión" size="secondary" tone="dark" onPress={signOut} />
          ) : (
            // Taller than the button it replaces: without scrolling, its own buttons would be out of sight.
            <View style={styles.confirm} accessibilityLiveRegion="polite" onLayout={() => scroll.current?.scrollToEnd({ animated: false })}>
              <Text accessibilityRole="header" style={styles.confirmTitle}>
                {unsent === 1 ? 'Tienes 1 cambio sin enviar' : `Tienes ${unsent} cambios sin enviar`}
              </Text>
              <Text style={styles.confirmBody}>
                Si cierras sesión, se quedan guardados en este teléfono y se envían cuando vuelvas a entrar aquí con tu cuenta.
              </Text>
              <Button3D label="Cerrar sesión" size="secondary" onPress={onSignOut} />
              <Button3D label="Cancelar" size="secondary" tone="dark" onPress={() => setUnsent(null)} />
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, gap: 16 },
  flex: { flex: 1 },
  // With a large letter the button goes under the text, instead of leaving it a few pixels.
  streakFace: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 16 },
  streakTexts: { flex: 1, minWidth: 140 },
  streakTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  streakDetail: { fontFamily: fonts.body, fontSize: 13, color: colors.textOnLight },
  sections: { gap: 8 },
  sectionsTitle: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnDark },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
  },
  sectionName: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  sectionDetail: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
  confirm: {
    gap: 10,
    padding: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  confirmTitle: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  confirmBody: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnDark },
  footer: { marginTop: 'auto', paddingTop: 8 },
});
