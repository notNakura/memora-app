// Notas de la evaluación (32) connected to the session and to Expo Router.
import { useLocalSearchParams } from 'expo-router';
import type { Grades } from '../../services/api/teacherAssessments';
import { useOpenOnce } from '../decks/routes';
import type { AssessmentsClient } from '../teacher-assessments/client';
import { editHref, useGoBack, useScope } from '../teacher-assessments/routes';
import { LoadGate, TeacherFrame, useLoad } from '../teacher/parts';
import { toId, useVisits } from '../teacher/routes';
import { GradesScreen } from './GradesScreen';
import { useGrades } from './useGrades';

export function GradesRoute() {
  const scope = useScope();
  const id = toId(useLocalSearchParams<{ assessmentId: string }>().assessmentId);
  return scope && id !== null ? <LoadedGrades key={`${scope.institutionId}:${id}`} client={scope.client} id={id} /> : null;
}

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
    />
  );
}
