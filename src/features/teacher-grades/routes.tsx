// Notas de la evaluación (32) and Dar tiempo extra connected to the session and to Expo Router.
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { Grades } from '../../services/api/teacherAssessments';
import { useOpenOnce } from '../decks/routes';
import { useLeaveGuard } from '../decks/useLeaveGuard';
import type { AssessmentsClient } from '../teacher-assessments/client';
import { editHref, LeaveSheet, useGoBack, useScope } from '../teacher-assessments/routes';
import { LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { useVisits } from '../shell/useVisits';
import { teacherHrefs, toId } from '../teacher/routes';
import { whileTeacher } from '../teacher/whileTeacher';
import { ExtraTimeScreen } from './ExtraTimeScreen';
import { EMPTY_GRANT, isWritten } from './grant';
import { GradesScreen } from './GradesScreen';
import { useGrades } from './useGrades';

export const GradesRoute = whileTeacher('Notas', function Grades() {
  const scope = useScope();
  const id = toId(useLocalSearchParams<{ assessmentId: string }>().assessmentId);
  return scope && id !== null ? <LoadedGrades key={`${scope.institutionId}:${id}`} client={scope.client} id={id} /> : null;
});

function LoadedGrades({ client, id }: { client: AssessmentsClient; id: number }) {
  const goBack = useGoBack();
  // Back from editing it, what was shown is old.
  const { state, outdated, reload, refresh, setData } = useLoad(() => client.grades(id), useVisits());
  if (state.status === 'ready') {
    return <ShownGrades client={client} grades={state.data} onChange={setData} outdated={outdated} onRefresh={() => void refresh()} />;
  }
  return (
    <TeacherFrame title="Notas" onBack={goBack}>
      <LoadGate state={state} onRetry={reload}>
        {() => null}
      </LoadGate>
    </TeacherFrame>
  );
}

type ShownProps = { client: AssessmentsClient; grades: Grades; onChange: (grades: Grades) => void; outdated: string | null; onRefresh: () => void };

function ShownGrades({ client, grades, onChange, outdated, onRefresh }: ShownProps) {
  const open = useOpenOnce();
  const goBack = useGoBack();
  const actions = useGrades({ client, grades, onChange, onRefresh });
  return (
    <GradesScreen
      grades={grades}
      actions={actions}
      outdated={outdated}
      onRefresh={onRefresh}
      onBack={goBack}
      onEdit={() => open(editHref(grades.assessment.assessmentId))}
      onStudent={(studentId) => open(teacherHrefs.student(grades.assessment.sectionId, studentId, grades.assessment.assessmentId))}
    />
  );
}

/** Dar tiempo extra. `assessment` is the one of the grades they came from. */
export const ExtraTimeRoute = whileTeacher('Dar tiempo extra', function ExtraTime() {
  const scope = useScope();
  const params = useLocalSearchParams<{ sectionId: string; studentId: string; assessment?: string }>();
  const sectionId = toId(params.sectionId);
  const studentId = toId(params.studentId);
  if (!scope || sectionId === null || studentId === null) return null;
  return (
    <GuardedExtraTime
      key={`${scope.institutionId}:${sectionId}:${studentId}`}
      client={scope.client}
      sectionId={sectionId}
      studentId={studentId}
      wanted={toId(params.assessment)}
    />
  );
});

function GuardedExtraTime(props: { client: AssessmentsClient; sectionId: number; studentId: number; wanted: number | null }) {
  const goBack = useGoBack();
  // Here, so that choosing another assessment keeps what was written.
  const [form, setForm] = useState(EMPTY_GRANT);
  const { asking, stay, leave } = useLeaveGuard(isWritten(form));
  return (
    <>
      <ExtraTimeScreen {...props} form={form} onForm={setForm} onBack={goBack} />
      <LeaveSheet visible={asking} onStay={stay} onLeave={() => leave()} />
    </>
  );
}
