// Evaluaciones: tab of the teacher with the assessments of their sections (CU-12, CU-25). There is no mockup: it follows
// the lists of Mazos (17).
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Notice } from '../../components/Notice';
import { ApiError } from '../../services/api/client';
import type { AssessmentSummary } from '../../services/api/teacherAssessments';
import { colors, fonts, radius, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { EmptyState, LoadGate, TeacherFrame, teacherStyles as t, useLoad } from '../teacher/parts';
import { errorReason, plural } from '../teacher/texts';
import type { AssessmentsClient } from './client';
import { datesText, STATUS } from './texts';

type Props = {
  client: Pick<AssessmentsClient, 'list' | 'remove'>;
  /** What was just done on another screen. */
  notice: string | null;
  /** Grows each time the person is back here. */
  visits: number;
  onNew: () => void;
  /** Revisar preguntas (31), or the assessment once it is published. */
  onOpen: (assessmentId: number) => void;
  /** Notas de la evaluación (32), once it is published. */
  onGrades: (assessmentId: number) => void;
  onArchived: () => void;
};

export function AssessmentsScreen({ client, notice, visits, onNew, onOpen, onGrades, onArchived }: Props) {
  const { state, outdated, reload, refresh, setData } = useLoad(() => client.list(), visits);
  const [asked, setAsked] = useState<AssessmentSummary | null>(null);
  const [deleted, setDeleted] = useState<{ text: string; visits: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** `busy` only disables the button on the next render: a double tap comes before. */
  const working = useRef(false);

  const ask = (assessment: AssessmentSummary | null) => {
    setProblem(null);
    setAsked(assessment);
  };
  const remove = async ({ assessmentId, title }: AssessmentSummary) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await client.remove(assessmentId).catch((err) => {
        // A retry after a lost answer: it was already deleted.
        if (!(err instanceof ApiError) || err.code !== 'ASSESSMENT_NOT_FOUND') throw err;
      });
      if (state.status === 'ready') setData(state.data.filter((a) => a.assessmentId !== assessmentId));
      // The rest of the list may have changed too.
      void refresh();
      setDeleted({ text: `Eliminaste el borrador «${title}».`, visits });
      setAsked(null);
    } catch (err) {
      setProblem(errorReason(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const told = deleted?.visits === visits ? deleted.text : notice;
  return (
    <TeacherFrame title="Evaluaciones" inTabs>
      {told ? <Notice message={told} /> : null}
      <Button3D label="Nueva evaluación" tone="amber" onPress={onNew} />
      {outdated ? (
        <>
          <Notice tone="error" message={`No pudimos actualizar esta lista: puede que falten tus últimos cambios. ${outdated}`} />
          <Button3D label="Actualizar" size="secondary" tone="dark" onPress={() => void reload()} />
        </>
      ) : null}
      <LoadGate state={state} onRetry={reload}>
        {(assessments) =>
          assessments.length === 0 ? (
            <EmptyState title="Aún no tienes evaluaciones" message="Crea una con las tarjetas de un mazo asignado a tu sección." />
          ) : (
            assessments.map((a) => (
              <AssessmentCard
                key={a.assessmentId}
                assessment={a}
                onOpen={() => onOpen(a.assessmentId)}
                onGrades={() => onGrades(a.assessmentId)}
                onDelete={() => ask(a)}
              />
            ))
          )
        }
      </LoadGate>
      {state.status === 'ready' ? <Button3D label="Secciones archivadas" size="secondary" tone="dark" onPress={onArchived} /> : null}
      <Sheet visible={asked !== null} title="¿Eliminar este borrador?" onClose={() => ask(null)}>
        <Text style={typography.body}>{`Se eliminará «${asked?.title}» con sus preguntas y no se puede recuperar. Ningún estudiante la ha visto.`}</Text>
        {problem ? <Notice tone="error" message={problem} /> : null}
        <Button3D label="Conservar borrador" onPress={() => ask(null)} />
        <Button3D
          label={busy ? 'Eliminando…' : 'Eliminar borrador'}
          size="secondary"
          tone="dark"
          disabled={busy}
          onPress={() => asked && void remove(asked)}
        />
      </Sheet>
    </TeacherFrame>
  );
}

const TAG_COLORS = { draft: colors.amber, scheduled: colors.mint, open: colors.teal, closed: colors.lilac };

type CardProps = {
  assessment: AssessmentSummary;
  /** Without it, only its grades can be read. */
  onOpen?: () => void;
  onGrades: () => void;
  onDelete?: () => void;
};

export function AssessmentCard({ assessment, onOpen, onGrades, onDelete }: CardProps) {
  const { title, phase, sectionName, subjectName, deckName, questionCount, minMastery, studentCount, submittedCount } = assessment;
  const open = phase === 'draft' ? 'Continuar' : 'Ver';
  return (
    <Card3D>
      <View style={t.cardBody}>
        <Text style={[styles.tag, { backgroundColor: TAG_COLORS[phase] }]}>{STATUS[phase]}</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={t.onLightSecondary}>{`${sectionName} · ${subjectName} · mazo ${deckName}`}</Text>
        <Text style={t.onLight}>{`${plural(questionCount, 'pregunta', 'preguntas')} · mínimo ${minMastery}\u00a0% de aciertos`}</Text>
        <Text style={t.onLight}>{datesText(assessment)}</Text>
        {phase === 'open' || phase === 'closed' ? (
          <Text style={t.onLight}>{`${submittedCount} de ${plural(studentCount, 'estudiante la presentó', 'estudiantes la presentaron')}`}</Text>
        ) : null}
        <View style={styles.actions}>
          {phase === 'draft' ? null : (
            <Button3D label="Notas" accessibilityLabel={`Notas de ${title}`} size="secondary" tone="ink" onPress={onGrades} style={styles.action} />
          )}
          {onOpen ? (
            <Button3D
              label={open}
              accessibilityLabel={`${open} ${title}`}
              size="secondary"
              tone={phase === 'draft' ? 'ink' : 'dark'}
              onPress={onOpen}
              style={styles.action}
            />
          ) : null}
          {phase === 'draft' && onDelete ? (
            <Button3D
              label="Eliminar"
              accessibilityLabel={`Eliminar el borrador ${title}`}
              size="secondary"
              tone="dark"
              onPress={onDelete}
              style={styles.action}
            />
          ) : null}
        </View>
      </View>
    </Card3D>
  );
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    overflow: 'hidden',
    fontFamily: fonts.bodySemi,
    fontSize: 13,
    color: colors.textOnLight,
  },
  title: { fontFamily: fonts.displaySemi, fontSize: 20, color: colors.textOnLight },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  action: { flexGrow: 1 },
});
