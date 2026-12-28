// "Mi fecha de examen" of Detalle del mazo (18) (RF-14, RF-30): the personal date next to the teacher's one.
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { DateField, formatDisplayDate } from '../../components/form/DateField';
import { TextLink } from '../../components/TextLink';
import { typography } from '../../theme';
import type { DeckStudy } from './deckDetail';
import { localDay } from './deckList';

/** Which date counts. `next` already is the nearest one from today on, the rule of the review queue. */
export function examNote({ mine, teacher, next }: DeckStudy['exam']): string {
  const teacherText = teacher ? `Fecha del profesor: ${formatDisplayDate(teacher)}.` : '';
  if (!mine) return teacher ? `${teacherText} Es la que se usa. Puedes poner otra para ti.` : 'Activa el modo examen para este mazo.';
  if (mine === teacher) return `${teacherText} Coincide con la tuya.`;
  if (mine === next) return teacher ? `${teacherText} Se usa la tuya, porque es la más cercana.` : 'El modo examen usa esta fecha.';
  // Not in use and earlier than any other: it is past.
  if (!teacher) return 'Tu fecha ya pasó. Cámbiala o quítala.';
  return mine < teacher
    ? `${teacherText} Es la que se usa, porque la tuya ya pasó.`
    : `${teacherText} Es la que se usa, porque es la más cercana.`;
}

type Props = {
  exam: DeckStudy['exam'];
  /** Resolves to whether it was saved. */
  onSave: (date: string | null) => Promise<boolean>;
};

export function ExamDateCard({ exam, onSave }: Props) {
  // The browser's date input reports half-typed years (0002): they are shown, not saved.
  const [draft, setDraft] = useState(exam.mine);
  useEffect(() => setDraft(exam.mine), [exam.mine]);
  const save = async (date: string | null) => {
    if (!(await onSave(date))) setDraft(exam.mine);
  };
  const change = (date: string) => {
    setDraft(date);
    if (date >= localDay(new Date()) && date !== exam.mine) void save(date);
  };
  return (
    <Card3D tone="dark" contentStyle={styles.card}>
      <DateField label="Mi fecha de examen" value={draft} onChange={change} minimumDate={new Date()} />
      <Text style={typography.secondary}>{examNote(exam)}</Text>
      {exam.mine ? <TextLink label="Quitar mi fecha" onPress={() => void save(null)} /> : null}
    </Card3D>
  );
}

const styles = StyleSheet.create({ card: { paddingVertical: 16, gap: 8 } });
