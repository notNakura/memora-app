// Pantalla 32 · Notas de la evaluación (RF-39, RF-41, CU-24, CU-25): how many presented it, the grade of each student,
// the CSV file and the actions of the assessment. Visual reference: design/pantallas_png/32_Notas_de_la_evaluacion.png
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Notice } from '../../components/Notice';
import type { Grades, StudentGrade } from '../../services/api/teacherAssessments';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { CloseSheet, ReopenSheet } from '../teacher-assessments/LifecycleSheets';
import { countingOf, decimal, gradeText, type Mark, marksOf, statusText, studentLabel } from './texts';
import { CAN_SHARE } from './saveCsv';
import { UnfinishedSheet, unfinishedOf } from './UnfinishedSheet';
import type { GradesActions } from './useGrades';

type Props = {
  grades: Grades;
  actions: GradesActions;
  /** Why what is shown may be old, when it could not be loaded again. */
  outdated: string | null;
  onRefresh: () => void;
  onBack: () => void;
  onEdit: () => void;
  /** Desempeño del estudiante (28), where extra time is granted. */
  onStudent: (studentId: number) => void;
};

export function GradesScreen({ grades, actions, outdated, onRefresh, onBack, onEdit, onStudent }: Props) {
  const { assessment, summary, students } = grades;
  const { message, busy } = actions;
  const [asking, setAsking] = useState<'close' | 'reopen' | 'export' | 'unfinished' | null>(null);
  /** With a large letter the columns do not fit: each student takes several lines and the buttons scroll. */
  const isStacked = useWindowDimensions().fontScale > 1.2;

  const ask = (what: typeof asking) => {
    actions.clearMessage();
    setAsking(what);
  };
  const confirm = async (work: Promise<boolean>) => {
    if (await work) setAsking(null);
  };
  const unfinished = assessment.isSectionArchived ? [] : unfinishedOf(students);
  const problem = message?.tone === 'error' ? <Notice tone="error" message={message.text} /> : null;
  const buttons = (
    <View style={styles.footer}>
      {asking === null && message ? <Notice tone={message.tone} message={message.text} /> : null}
      {assessment.isSectionArchived ? null : assessment.phase === 'closed' ? (
        <Button3D label="Reabrir" size="secondary" tone="dark" disabled={busy !== null} onPress={() => ask('reopen')} />
      ) : (
        <View style={styles.actions}>
          <Button3D label="Cerrar ahora" size="secondary" tone="dark" disabled={busy !== null} onPress={() => ask('close')} style={styles.action} />
          <Button3D label="Editar" size="secondary" tone="dark" disabled={busy !== null} onPress={onEdit} style={styles.action} />
        </View>
      )}
      <Button3D
        label={busy === 'export' ? 'Exportando…' : 'Exportar notas (CSV)'}
        disabled={busy !== null || students.length === 0}
        onPress={() => (CAN_SHARE ? ask('export') : void actions.exportCsv())}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={students}
        keyExtractor={(s) => String(s.studentId)}
        renderItem={({ item, index }) => (
          <StudentRow
            student={item}
            isStacked={isStacked}
            isFirst={index === 0}
            isLast={index === students.length - 1}
            // The rest can no longer be consulted there.
            onPress={item.isEnrolled && !assessment.isSectionArchived ? () => onStudent(item.studentId) : undefined}
          />
        )}
        style={styles.list}
        contentContainerStyle={[styles.column, styles.content]}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title={assessment.title} onBack={onBack} fontSize={26} />
            <View style={styles.about}>
              <Text style={typography.secondary}>{statusText(assessment)}</Text>
              <Text style={typography.secondary}>{`${assessment.sectionName} · ${assessment.subjectName}`}</Text>
              {assessment.isSectionArchived ? (
                <Text style={typography.secondary}>La sección está archivada: solo puedes ver y exportar sus notas.</Text>
              ) : null}
            </View>
            {outdated ? (
              <>
                <Notice tone="error" message={`No pudimos actualizar las notas: puede que falten las últimas. ${outdated}`} />
                <Button3D label="Actualizar" size="secondary" tone="dark" onPress={onRefresh} />
              </>
            ) : null}
            <View style={styles.summary}>
              <Fact tone="white" value={`${summary.submittedCount}/${summary.studentCount}`} label="Presentaron" spoken={`Presentaron ${summary.submittedCount} de ${summary.studentCount}`} />
              <Fact tone="mint" value={String(summary.reachedCount)} label={`Alcanzaron ${assessment.minMastery}\u00a0%`} />
              <Fact
                tone="dark"
                value={summary.averageGrade === null ? '—' : decimal(summary.averageGrade)}
                label="Promedio sobre 20"
                spoken={summary.averageGrade === null ? 'Promedio: sin notas todavía' : `Promedio: ${decimal(summary.averageGrade)} sobre 20`}
              />
            </View>
            {assessment.isSectionArchived || students.length === 0 ? null : (
              <Text style={typography.secondary}>Toca a un estudiante para ver su desempeño o darle tiempo extra.</Text>
            )}
            {unfinished.length === 0 ? null : (
              <Button3D
                label={`Intentos sin terminar (${unfinished.length})`}
                size="secondary"
                tone="dark"
                disabled={busy !== null}
                onPress={() => ask('unfinished')}
              />
            )}
            {isStacked || students.length === 0 ? null : (
              // Each row already says what its numbers are.
              <View style={[styles.row, styles.tableHead]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
                <Text style={[styles.headText, styles.name]}>Estudiante</Text>
                <Text style={[styles.headText, styles.mastery]}>Aciertos</Text>
                <Text style={[styles.headText, styles.attempt]}>Intento</Text>
                <Text style={[styles.headText, styles.grade]}>Nota /20</Text>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={typography.body}>La sección aún no tiene estudiantes.</Text>}
        ListFooterComponent={isStacked ? buttons : undefined}
      />
      {isStacked ? null : <View style={styles.column}>{buttons}</View>}
      <CloseSheet
        visible={asking === 'close'}
        // The same count as above: with those who presented it and left the section.
        counts={summary}
        problem={problem}
        busy={busy !== null}
        onClose={() => ask(null)}
        onConfirm={() => void confirm(actions.close())}
      />
      <ReopenSheet
        visible={asking === 'reopen'}
        problem={problem}
        busy={busy !== null}
        onClose={() => ask(null)}
        onConfirm={(closesAt) => void confirm(actions.reopen(closesAt))}
      />
      {asking === 'unfinished' ? (
        <UnfinishedSheet
          assessment={assessment}
          unfinished={unfinished}
          problem={problem}
          busy={busy !== null}
          onClose={() => ask(null)}
          onVoid={(target) => void confirm(actions.voidAttempt(target))}
        />
      ) : null}
      {/* It stays until it ends: on the iPhone the options to share open over it. */}
      <Sheet visible={asking === 'export'} title="Exportar notas" onClose={() => ask(null)}>
        <Text style={typography.body}>El archivo tiene cédulas, nombres y notas: envíalo solo a quien deba verlo.</Text>
        {problem}
        <Button3D label={busy === 'share' ? 'Preparando…' : 'Compartir'} disabled={busy !== null} onPress={() => void confirm(actions.shareCsv())} />
        <Button3D
          label={busy === 'export' ? 'Guardando…' : 'Guardar en una carpeta'}
          size="secondary"
          tone="dark"
          disabled={busy !== null}
          onPress={() => void confirm(actions.exportCsv())}
        />
      </Sheet>
    </SafeAreaView>
  );
}

function Fact({ tone, value, label, spoken }: { tone: 'white' | 'mint' | 'dark'; value: string; label: string; spoken?: string }) {
  const color = tone === 'dark' ? colors.textOnDark : colors.textOnLight;
  // A card that does not fit goes to the next line, instead of breaking its words.
  const flexBasis = 100 * Math.max(1, useWindowDimensions().fontScale);
  return (
    <View accessible accessibilityLabel={spoken ?? `${label}: ${value}`} style={[styles.fact, { flexBasis }]}>
      <Card3D tone={tone} style={styles.factCard} contentStyle={styles.factBody}>
        <Text style={[styles.factValue, { color }]}>{value}</Text>
        <Text style={[styles.factLabel, { color }]}>{label}</Text>
      </Card3D>
    </View>
  );
}

const MARK_COLORS: Record<Mark['tone'], string> = { plan: colors.amber, granted: colors.mint, plain: colors.textSecondaryOnDark };

type RowProps = { student: StudentGrade; isStacked: boolean; isFirst: boolean; isLast: boolean; onPress?: () => void };

function StudentRow({ student, isStacked, isFirst, isLast, onPress }: RowProps) {
  const counting = countingOf(student);
  const mastery = counting ? `${decimal(counting.masteryPct)}\u00a0%` : '—';
  const attempt = counting ? String(counting.attemptNumber) : '—';
  const grade = counting ? decimal(counting.grade) : '—';
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={studentLabel(student)}
      accessibilityHint={onPress ? 'Abre su desempeño' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        isStacked && styles.stacked,
        isStacked && isFirst && styles.firstStacked,
        isLast && styles.lastRow,
        pressed && styles.pressed,
      ]}
    >
      <View style={!isStacked && styles.name}>
        <Text style={typography.body}>{student.name}</Text>
        {marksOf(student).map(({ tone, text }) => (
          <Text key={text} style={[typography.secondary, { color: MARK_COLORS[tone] }]}>
            {text}
          </Text>
        ))}
      </View>
      {isStacked ? (
        <Text style={typography.bodyStrong}>
          {counting ? `Nota ${gradeText(counting.grade)} · ${mastery} de aciertos · intento ${attempt}` : 'Aún no la presenta'}
        </Text>
      ) : (
        <>
          <Text style={[typography.body, styles.mastery]}>{mastery}</Text>
          <Text style={[typography.body, styles.attempt]}>{attempt}</Text>
          <Text style={[typography.bodyStrong, styles.grade]}>{grade}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  column: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingHorizontal: spacing.screenX },
  list: { flex: 1 },
  content: { paddingTop: 20, paddingBottom: 20, gap: 2 },
  header: { gap: 14 },
  about: { gap: 2 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fact: { flexGrow: 1 },
  factCard: { flexGrow: 1 },
  factBody: { padding: 12, gap: 2 },
  factValue: { fontFamily: fonts.display, fontSize: 24 },
  factLabel: { fontFamily: fonts.body, fontSize: 13, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.surfaceEdge },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
  // Without the row of titles above it.
  firstStacked: { marginTop: 12, borderTopLeftRadius: radius.field, borderTopRightRadius: radius.field },
  lastRow: { borderBottomLeftRadius: radius.field, borderBottomRightRadius: radius.field },
  tableHead: { backgroundColor: colors.surfaceEdge, borderTopLeftRadius: radius.field, borderTopRightRadius: radius.field, minHeight: 36 },
  headText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textOnDark },
  name: { flex: 1 },
  mastery: { width: 68 },
  attempt: { width: 50 },
  grade: { width: 56 },
  footer: { paddingVertical: 12, gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1, flexBasis: 140 },
});
