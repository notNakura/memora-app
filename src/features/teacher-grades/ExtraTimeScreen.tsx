// Dar tiempo extra (RF-42, CU-23 step 5, CU-25), from Desempeño del estudiante (28): the assessment, the minutes or a
// closing date of their own, and the reason. There is no mockup: it follows Crear evaluación (30).
import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { ApiError } from '../../services/api/client';
import type { AssessmentSummary, Grades } from '../../services/api/teacherAssessments';
import { typography } from '../../theme';
import type { AssessmentsClient } from '../teacher-assessments/client';
import { DateTimeField } from '../teacher-assessments/DateTimeField';
import { nextWeek } from '../teacher-assessments/LifecycleSheets';
import { fromServer, momentText } from '../teacher-assessments/texts';
import { EmptyState, LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { errorMessage } from '../teacher/texts';
import { checkGrant, EMPTY_GRANT, type GrantErrors, type GrantForm, grantedText, grantOf, hasTimeLimit, isClosedFor, MAX_REASON } from './grant';
import { countingOf, gradeText, statusText } from './texts';

export const MINUTES_NOT_ENOUGH =
  'Los minutos quedaron guardados, pero la evaluación ya cerró: elige hasta cuándo puede presentarla este estudiante.';
export const NOT_CHECKED = 'El tiempo extra quedó guardado, pero no pudimos comprobar si la evaluación sigue abierta. Revisa tu conexión y vuelve a entrar.';

type Props = {
  client: Pick<AssessmentsClient, 'list' | 'grades' | 'grant'>;
  sectionId: number;
  studentId: number;
  /** The assessment they came from. */
  wanted: number | null;
  form: GrantForm;
  onForm: (form: GrantForm) => void;
  onBack: () => void;
};

export function ExtraTimeScreen({ client, sectionId, studentId, wanted, form, onForm, onBack }: Props) {
  const { state, reload } = useLoad(async () => (await client.list()).filter((a) => a.sectionId === sectionId && a.phase !== 'draft'));
  const [chosen, setChosen] = useState(wanted);
  return (
    <TeacherFrame title="Dar tiempo extra" onBack={onBack}>
      <LoadGate state={state} onRetry={reload}>
        {(assessments) => {
          if (assessments.length === 0) {
            return <EmptyState title="No hay evaluaciones publicadas" message="Cuando publiques una en esta sección, podrás darle tiempo extra." />;
          }
          const assessment = assessments.length === 1 ? assessments[0] : assessments.find((a) => a.assessmentId === chosen);
          if (!assessment) {
            return (
              <>
                <Text style={typography.body}>¿En cuál evaluación?</Text>
                {assessments.map((a) => (
                  <OptionRow key={a.assessmentId} title={a.title} description={statusText(a)} selected={false} onPress={() => setChosen(a.assessmentId)} />
                ))}
              </>
            );
          }
          return (
            <Target
              key={assessment.assessmentId}
              client={client}
              assessment={assessment}
              studentId={studentId}
              form={form}
              onForm={onForm}
              onOther={assessments.length > 1 ? () => setChosen(null) : null}
            />
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

type TargetProps = Pick<Props, 'client' | 'studentId' | 'form' | 'onForm'> & { assessment: AssessmentSummary; onOther: (() => void) | null };

function Target({ client, assessment, studentId, form, onForm, onOther }: TargetProps) {
  const id = assessment.assessmentId;
  const { state, reload, setData } = useLoad(() => client.grades(id));
  const [errors, setErrors] = useState<GrantErrors>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** `busy` only disables the button on the next render: a double tap comes before. */
  const working = useRef(false);

  const change = (part: Partial<GrantForm>) => {
    // While it is being sent, what is written after it would be lost.
    if (working.current) return;
    setErrors({});
    setMessage(null);
    onForm({ ...form, ...part });
  };

  const send = async (grades: Grades) => {
    const student = grades.students.find((s) => s.studentId === studentId);
    if (!student || working.current) return;
    const found = checkGrant(form, grades.assessment, student);
    setErrors(found);
    setMessage(null);
    if (Object.keys(found).length > 0) return;
    working.current = true;
    setBusy(true);
    try {
      // Repeating it after a lost answer leaves the same.
      const { extraTimeSec, newClosesAt } = await client.grant(id, studentId, grantOf(form, grades.assessment));
      // It may have been closed from another device since this was loaded: a date of their own is worth it anyway.
      const now = form.closesAt ? null : await client.grades(id).catch(() => null);
      setData(now ?? { ...grades, students: grades.students.map((s) => (s === student ? { ...s, extraTimeSec, newClosesAt } : s)) });
      if (now && isClosedFor(now.assessment, { extraTimeSec, newClosesAt })) {
        onForm({ ...EMPTY_GRANT, reason: form.reason });
        setErrors({ closesAt: MINUTES_NOT_ENOUGH });
        return;
      }
      onForm(EMPTY_GRANT);
      if (!now && !form.closesAt) {
        setMessage({ tone: 'error', text: NOT_CHECKED });
        return;
      }
      setMessage({ tone: 'info', text: `Listo. ${student.name} lo verá en su teléfono cuando se sincronice.` });
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      const byField = { minutes: fields.extraTimeSec, closesAt: fields.newClosesAt, reason: fields.reason };
      setErrors(byField);
      if (!Object.values(byField).some(Boolean)) setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <OptionRow
        title={assessment.title}
        description={statusText(state.status === 'ready' ? state.data.assessment : assessment)}
        selected
        onPress={() => undefined}
      />
      {onOther ? <Button3D label="Elegir otra evaluación" size="secondary" tone="dark" disabled={busy} onPress={onOther} /> : null}
      <LoadGate state={state} onRetry={reload}>
        {(grades) => {
          const student = grades.students.find((s) => s.studentId === studentId && s.isEnrolled);
          if (!student) return <Notice tone="error" message="Este estudiante ya no está en la sección." />;
          const granted = grantedText(student);
          const counting = countingOf(student);
          const everyone = fromServer(grades.assessment.closesAt);
          return (
            <>
              <Text style={typography.heading}>{student.name}</Text>
              {counting ? <Text style={typography.body}>{`Ya la presentó: nota ${gradeText(counting.grade)}, intento ${counting.attemptNumber}.`}</Text> : null}
              {granted ? <Text style={typography.body}>{`Ya tiene ${granted}. Lo que dejes vacío queda igual.`}</Text> : null}
              {hasTimeLimit(grades.assessment) ? (
                <TextField
                  label={student.extraTimeSec > 0 ? 'Nuevo tiempo extra en total (minutos)' : 'Tiempo extra (minutos)'}
                  value={form.minutes}
                  onChangeText={(minutes) => change({ minutes: minutes.trim() })}
                  keyboardType="number-pad"
                  maxLength={3}
                  editable={!busy}
                  error={errors.minutes}
                />
              ) : (
                <Text style={typography.body}>Esta evaluación no tiene límite de tiempo: puedes darle una fecha de cierre propia.</Text>
              )}
              <DateTimeField
                label="Cierre solo para este estudiante"
                value={form.closesAt}
                onChange={(closesAt) => change({ closesAt })}
                empty={student.newClosesAt || !everyone ? 'Sin cambios' : `El de todos: ${momentText(everyone)}`}
                start={nextWeek()}
                error={errors.closesAt}
                disabled={busy}
              />
              <TextField
                label="Motivo"
                value={form.reason}
                onChangeText={(reason) => change({ reason })}
                maxLength={MAX_REASON}
                multiline
                editable={!busy}
                error={errors.reason}
              />
              <Text style={typography.secondary}>El motivo queda en la bitácora de la institución.</Text>
              {message ? <Notice tone={message.tone} message={message.text} /> : null}
              <Button3D label={busy ? 'Guardando…' : 'Conceder'} tone="amber" disabled={busy} onPress={() => void send(grades)} />
            </>
          );
        }}
      </LoadGate>
    </>
  );
}
