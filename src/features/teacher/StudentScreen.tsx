// Pantalla 28 · Desempeño del estudiante (RF-38, RF-46, CU-23): mastery per unit, last review, plan,
// streak, recent activity, assessments and most failed cards of one student of the teacher's section, from the
// card_state / review_log already synced. Birth date and sex are never shown (RNF-12).
// "Desbloquear unidad" (RF-46) and "Retirar de la sección" (RF-45) work here; "Dar tiempo extra" (RF-42) has its own screen.
// Visual reference: design/pantallas_png/28_Desempeno_del_estudiante.png
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Confirmation } from '../../components/Confirmation';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { Outcome, useResult } from '../../components/Outcome';
import { TextLink } from '../../components/TextLink';
import type { StudentPerformance } from '../../services/api/teacher';
import { UNIT_MASTERY } from '../../services/review/queueOrder';
import { colors, fonts, radius } from '../../theme';
import { lockedUnits } from './localSections';
import { Bar, LoadGate, SectionTitle, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { daysAgoText, decimalText, errorMessage, formatNationalId, MASTERY_NOTE, percentLabel, percentText, plural } from './texts';
import { WeekActivity } from './WeekActivity';

type Props = {
  client: TeacherClient;
  sectionId: number;
  studentId: number;
  /** Which units have cards to study, from the phone. */
  readUnitsWithCards: () => Promise<Set<number>>;
  onBack: () => void;
  onExtraTime: () => void;
  /** The student is no longer in the section. Returns whether the screen closes: not while another one is over it. */
  onRemoved: () => boolean;
};

const unitName = (u: { number: number; name: string }) => `Unidad ${u.number} · ${u.name}`;

function subtitleOf(p: StudentPerformance) {
  const parts = [p.student.nationalId ? `C.I. ${formatNationalId(p.student.nationalId)}` : null];
  if (p.student.extendedTime) parts.push('tiempo extendido activo');
  return parts.filter(Boolean).join(' · ') || undefined;
}

export function StudentScreen({ client, sectionId, studentId, readUnitsWithCards, onBack, onExtraTime, onRemoved }: Props) {
  const { state, reload } = useLoad(async () => {
    const [p, withCards] = await Promise.all([client.student(sectionId, studentId), readUnitsWithCards().catch(() => new Set<number>())]);
    return { ...p, locked: lockedUnits(p.units, withCards) };
  });
  const { fontScale } = useWindowDimensions();
  const { result, show, clear } = useResult();
  const [error, setError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState<'choose' | 'confirm' | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [unitId, setUnitId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ unit?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const ready = state.status === 'ready' ? state.data : null;

  const askUnlock = () => {
    const errors = {
      unit: unitId === null ? 'Elige una unidad.' : undefined,
      reason: reason.trim() === '' ? 'Escribe la justificación.' : undefined,
    };
    setFieldErrors(errors);
    setError(null);
    if (!errors.unit && !errors.reason) setUnlocking('confirm');
  };
  const unlock = async (unit: StudentPerformance['units'][number]) => {
    setBusy(true);
    setError(null);
    clear();
    try {
      await client.unlockUnit(sectionId, studentId, unit.unitId, reason.trim());
      setUnlocking(null);
      setUnitId(null);
      setReason('');
      await reload();
      show('unlock', `Desbloqueaste la Unidad ${unit.number}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** Leaves once: they may go back while the student is being removed, and the screen is still there while it closes. */
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const leave = (go: () => void) => {
    if (!open.current) return;
    open.current = false;
    go();
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    clear();
    try {
      await client.removeStudent(sectionId, studentId);
      // Still busy from here on: the student is already out.
      if (!open.current) return;
      open.current = !onRemoved();
      if (open.current) setRemoved(true);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <TeacherFrame title={ready ? ready.student.name : 'Estudiante'} subtitle={ready ? subtitleOf(ready) : undefined} onBack={() => leave(onBack)}>
      <LoadGate state={state} onRetry={reload}>
        {(p) => {
          const { name } = p.student;
          const chosen = p.locked.find((u) => u.unitId === unitId);
          const half = [styles.action, { flexBasis: 140 * Math.max(1, fontScale) }];
          return (
            <>
              <Card3D>
                <View style={t.cardBody}>
                  <View style={t.row}>
                    <Text style={[t.onLightStrong, t.grow]}>Dominio general</Text>
                    {p.overall === null ? null : <Text style={styles.overall}>{percentText(p.overall)}</Text>}
                  </View>
                  <Text style={t.onLightSecondary}>{p.overall === null ? 'Aún no ha repasado' : MASTERY_NOTE}</Text>
                  {p.units.map((u) => {
                    const unit = unitName(u);
                    return (
                      <View key={u.unitId} style={styles.unit} accessible accessibilityLabel={`${unit}: ${percentLabel(u.mastery)}`}>
                        <View style={t.row}>
                          <Text style={[t.onLight, t.grow]}>{unit}</Text>
                          {u.unlocked ? <Text style={styles.tag}>Desbloqueada</Text> : null}
                          <Text style={t.percent}>{percentText(u.mastery)}</Text>
                        </View>
                        <Bar value={u.mastery} tone={u.mastery !== null && u.mastery < 50 ? 'amber' : 'teal'} />
                      </View>
                    );
                  })}
                </View>
              </Card3D>

              <Card3D tone="dark">
                <View style={t.cardBody}>
                  <Fact label="Último repaso" value={daysAgoText(p.daysSinceReview)} />
                  <Fact
                    label="Plan de refuerzo"
                    value={p.plan === null ? 'Sin plan' : p.plan.completed ? 'Completado' : `Día ${p.plan.day} de ${p.plan.days}`}
                  />
                  <Fact
                    label="Racha"
                    value={
                      p.streak === null
                        ? 'Sin racha todavía'
                        : `${plural(p.streak.currentDays, 'día', 'días')} (mejor: ${p.streak.bestStreak})`
                    }
                  />
                </View>
              </Card3D>

              {p.activity.length > 0 ? <WeekActivity days={p.activity} /> : null}

              <SectionTitle>Evaluaciones</SectionTitle>
              {p.assessments.length === 0 ? (
                <Text style={t.onDarkSecondary}>Aún no presenta evaluaciones.</Text>
              ) : (
                p.assessments.map((a) => (
                  <Card3D key={`${a.assessmentId}-${a.attemptNumber}`} tone="dark">
                    <View style={t.row}>
                      <View style={t.grow}>
                        <Text style={t.onDark}>{a.title}</Text>
                        <Text style={t.onDarkSecondary}>
                          {a.masteryPct === null
                            ? `Intento ${a.attemptNumber}`
                            : `Intento ${a.attemptNumber} · ${percentText(a.masteryPct)} de aciertos`}
                        </Text>
                      </View>
                      {a.grade === null ? null : (
                        <Text style={styles.grade} accessibilityLabel={`Nota: ${decimalText(a.grade)} sobre 20`}>{`${decimalText(a.grade)}/20`}</Text>
                      )}
                    </View>
                  </Card3D>
                ))
              )}

              <SectionTitle>Tarjetas que más falla</SectionTitle>
              {p.hardestCards.length === 0 ? (
                <Text style={t.onDarkSecondary}>Aún no hay tarjetas falladas.</Text>
              ) : (
                p.hardestCards.map((c) => (
                  <View key={c.cardId} style={[t.row, styles.cardRow]}>
                    <Text style={[t.onDark, t.grow]}>{c.front}</Text>
                    <Text style={styles.lapses}>{plural(c.lapses, 'fallo', 'fallos')}</Text>
                  </View>
                ))
              )}

              <View style={styles.actions}>
                <Button3D label="Dar tiempo extra" size="secondary" tone="dark" onPress={onExtraTime} disabled={busy} style={half} />
                <Button3D
                  label="Desbloquear unidad"
                  size="secondary"
                  tone="dark"
                  onPress={() => {
                    clear();
                    setUnlocking((v) => (v ? null : 'choose'));
                  }}
                  disabled={busy}
                  style={half}
                />
              </View>

              <Outcome result={result} at="unlock" />
              {unlocking && p.locked.length === 0 ? (
                <Notice message={`Ahora ${name} no tiene unidades bloqueadas: puede estudiar las tarjetas de todas.`} />
              ) : unlocking === 'confirm' && chosen ? (
                <Confirmation
                  title={`¿Desbloquear la Unidad ${chosen.number}?`}
                  message={`${name} recibirá las tarjetas nuevas de la ${unitName(chosen)} aunque no domine la anterior. No se puede deshacer.`}
                  confirmLabel="Sí, desbloquear unidad"
                  busy={busy}
                  error={error}
                  onConfirm={() => void unlock(chosen)}
                  onCancel={() => setUnlocking(null)}
                />
              ) : unlocking ? (
                <View style={styles.panel}>
                  <Text style={t.onDarkSecondary}>
                    {`Una unidad se abre sola cuando la anterior llega al ${UNIT_MASTERY * 100}\u00a0% de dominio. Si desbloqueas una, ${name} puede empezar sus tarjetas nuevas sin esperar.`}
                  </Text>
                  {p.locked.map((u) => (
                    <OptionRow
                      key={u.unitId}
                      title={`Unidad ${u.number}`}
                      description={u.name}
                      selected={unitId === u.unitId}
                      onPress={() => setUnitId(u.unitId)}
                    />
                  ))}
                  {fieldErrors.unit ? <Notice tone="error" message={fieldErrors.unit} /> : null}
                  <TextField
                    label="Justificación"
                    value={reason}
                    onChangeText={setReason}
                    maxLength={200}
                    error={fieldErrors.reason}
                  />
                  <Button3D label="Continuar" disabled={busy} onPress={askUnlock} />
                </View>
              ) : null}

              {removed ? (
                <Notice message={`${name} ya no está en la sección.`} />
              ) : removing ? (
                <View style={styles.panel}>
                  <Notice
                    message={`${name} dejará de ver esta sección, sus mazos y sus evaluaciones. Lo que ya hizo se conserva.`}
                  />
                  <Button3D label="Sí, retirar de la sección" tone="amber" disabled={busy} onPress={() => void remove()} />
                  <TextLink label="Cancelar" onPress={() => setRemoving(false)} style={styles.center} />
                </View>
              ) : (
                <Button3D label="Retirar de la sección" size="secondary" tone="dark" onPress={() => setRemoving(true)} />
              )}

              {error && !unlocking ? <Notice tone="error" message={error} /> : null}
            </>
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={t.row}>
      <Text style={[t.onDarkSecondary, t.grow]}>{label}</Text>
      <Text style={t.onDark}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overall: { fontFamily: fonts.display, fontSize: 32, color: colors.textOnLight },
  unit: { gap: 6 },
  tag: {
    fontFamily: fonts.bodySemi,
    fontSize: 12,
    color: colors.textOnLight,
    backgroundColor: colors.mint,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  grade: { fontFamily: fonts.display, fontSize: 28, color: colors.amber },
  cardRow: { paddingVertical: 6 },
  lapses: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.amber },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1, flexShrink: 1 },
  panel: { gap: 12 },
  center: { alignSelf: 'center' },
});
