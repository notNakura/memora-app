// The attempts of an assessment that nobody ended, and voiding one whose phone will never end it (memora-api#61).
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { AssessmentSummary, StudentGrade, UnfinishedAttempt } from '../../services/api/teacherAssessments';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { isClosedFor } from './grant';
import { unfinishedText } from './texts';

export type Unfinished = { student: StudentGrade; attempt: UnfinishedAttempt };

export const unfinishedOf = (students: StudentGrade[]): Unfinished[] =>
  students.flatMap((student) => (student.unfinishedAttempt ? [{ student, attempt: student.unfinishedAttempt }] : []));

export const UNSENT =
  'Puede tener respuestas guardadas en un teléfono sin conexión que todavía no nos llegaron. Si anulas el intento, se pierden todas sus respuestas, también esas, y no se puede deshacer.';
export const STILL_TIME = 'Todavía tiene tiempo: puede estar respondiendo ahora mismo.';

type Props = {
  assessment: AssessmentSummary;
  unfinished: Unfinished[];
  /** Why the last try failed. */
  problem: ReactNode;
  busy: boolean;
  onClose: () => void;
  onVoid: (target: Unfinished) => void;
};

/** Mount it to open it: it starts with the list. */
export function UnfinishedSheet({ assessment, unfinished, problem, busy, onClose, onVoid }: Props) {
  /** Kept as it was chosen: when the list changes, another attempt is never voided in its place. */
  const [target, setTarget] = useState<Unfinished | null>(null);
  if (!target) {
    return (
      <Sheet visible title="Intentos sin terminar" onClose={onClose}>
        <Text style={typography.body}>
          Cada intento se termina en el teléfono donde empezó. Si un estudiante perdió el suyo o reinstaló la aplicación, puedes anularlo para que empiece otro.
        </Text>
        {unfinished.map((item) => (
          <View key={item.attempt.attemptId} style={styles.item}>
            <View accessible>
              <Text style={typography.bodyStrong}>{item.student.name}</Text>
              <Text style={typography.secondary}>{unfinishedText(item.attempt)}</Text>
            </View>
            <Button3D
              label="Anular…"
              accessibilityLabel={`Anular el intento de ${item.student.name}`}
              size="secondary"
              tone="dark"
              onPress={() => setTarget(item)}
              style={styles.button}
            />
          </View>
        ))}
      </Sheet>
    );
  }
  const { student, attempt } = target;
  return (
    <Sheet visible title={`¿Anular el intento de ${student.name}?`} onClose={onClose}>
      <Text style={typography.secondary}>{unfinishedText(attempt)}</Text>
      {attempt.isTimeUp ? null : <Text style={typography.bodyStrong}>{STILL_TIME}</Text>}
      <Text style={typography.body}>{UNSENT}</Text>
      <Text style={typography.body}>
        {isClosedFor(assessment, student)
          ? 'La evaluación ya cerró para este estudiante: para presentarla otra vez necesitará otra fecha de cierre.'
          : 'Podrá empezar otro mientras la evaluación siga abierta.'}
      </Text>
      <Text style={typography.secondary}>Queda en la bitácora de la institución.</Text>
      {problem}
      <Button3D label="Dejarlo como está" onPress={onClose} />
      <Button3D label={busy ? 'Anulando…' : 'Anular intento'} size="secondary" tone="dark" disabled={busy} onPress={() => onVoid(target)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { gap: 8, paddingVertical: 4 },
  button: { alignSelf: 'flex-start' },
});
