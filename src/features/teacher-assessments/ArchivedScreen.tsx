// Assessments of the archived sections (CU-24): only their grades can be read.
import { LoadGate, EmptyState, TeacherFrame, useLoad } from '../teacher/parts';
import { AssessmentCard } from './AssessmentsScreen';
import type { AssessmentsClient } from './client';

type Props = { client: Pick<AssessmentsClient, 'listArchived'>; onBack: () => void; onGrades: (assessmentId: number) => void };

export function ArchivedScreen({ client, onBack, onGrades }: Props) {
  const { state, reload } = useLoad(() => client.listArchived());
  return (
    <TeacherFrame title="Secciones archivadas" subtitle="Puedes ver y exportar las notas de sus evaluaciones." onBack={onBack}>
      <LoadGate state={state} onRetry={reload}>
        {(assessments) =>
          assessments.length === 0 ? (
            <EmptyState title="No hay evaluaciones aquí" message="Cuando se archive una de tus secciones, aquí estarán las notas de sus evaluaciones." />
          ) : (
            assessments.map((a) => <AssessmentCard key={a.assessmentId} assessment={a} onGrades={() => onGrades(a.assessmentId)} />)
          )
        }
      </LoadGate>
    </TeacherFrame>
  );
}
