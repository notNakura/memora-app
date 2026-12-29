// Closing and reopening an assessment (RF-41, CU-25), from its questions (31) and from its grades (32).
import { type ReactNode, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { AssessmentSummary } from '../../services/api/teacherAssessments';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { plural } from '../teacher/texts';
import { DateTimeField } from './DateTimeField';

type Props = {
  visible: boolean;
  /** Why the last try failed. */
  problem: ReactNode;
  busy: boolean;
  onClose: () => void;
};

export const nextWeek = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59);
};

type CloseProps = Props & { counts: Pick<AssessmentSummary, 'submittedCount' | 'studentCount'>; onConfirm: () => void };

export function CloseSheet({ visible, counts: { submittedCount, studentCount }, problem, busy, onClose, onConfirm }: CloseProps) {
  return (
    <Sheet visible={visible} title="¿Cerrar la evaluación?" onClose={onClose} closeLabel={null}>
      <Text style={typography.body}>
        {`Nadie más podrá empezarla. ${submittedCount} de ${plural(studentCount, 'estudiante ya la presentó', 'estudiantes ya la presentaron')}. Podrás reabrirla con otra fecha de cierre.`}
      </Text>
      {problem}
      <Button3D label="Dejarla como está" onPress={onClose} />
      <Button3D label={busy ? 'Cerrando…' : 'Cerrar ahora'} size="secondary" tone="dark" disabled={busy} onPress={onConfirm} />
    </Sheet>
  );
}

export function ReopenSheet({ visible, problem, busy, onClose, onConfirm }: Props & { onConfirm: (closesAt: string) => void }) {
  const [newClose, setNewClose] = useState<string | null>(null);
  return (
    <Sheet visible={visible} title="Reabrir la evaluación" onClose={onClose} closeLabel="Cancelar">
      <Text style={typography.body}>
        Se abre de inmediato, aunque la hayas cerrado antes de su hora de apertura. Tus estudiantes podrán presentarla hasta la nueva fecha de cierre.
        Quienes ya la presentaron pueden haber visto las respuestas correctas de lo que fallaron.
      </Text>
      <DateTimeField label="Nuevo cierre" value={newClose} onChange={setNewClose} empty="Elegir" start={nextWeek()} disabled={busy} />
      {problem}
      <Button3D label={busy ? 'Reabriendo…' : 'Reabrir'} tone="teal" disabled={busy || newClose === null} onPress={() => newClose && onConfirm(newClose)} />
    </Sheet>
  );
}
