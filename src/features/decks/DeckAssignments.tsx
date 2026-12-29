// "Tus secciones" of Detalle del mazo (18), only for the teacher (RF-09, CU-08): where the deck is assigned, with its
// exam date, and the sheets to assign it, change the date or unassign it.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { DateField, formatDisplayDate } from '../../components/form/DateField';
import { FieldError } from '../../components/form/FieldError';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { TextLink } from '../../components/TextLink';
import type { SyncDatabase } from '../../services/sync/database';
import { colors, radius, typography } from '../../theme';
import { PillButton, Sheet } from '../academic/parts';
import type { SectionOfDeck } from './assignments';
import type { DeckContent, DeckScope } from './deckDetail';
import { localDay } from './deckList';
import { type AssignmentsClient, useAssignments } from './useAssignments';

type Props = {
  db: SyncDatabase;
  scope: DeckScope;
  /** Of an institution: a personal deck is not assigned. */
  deck: Pick<DeckContent, 'subjectName' | 'visibility'> & { subjectId: number };
  client: AssignmentsClient;
  onDeckChanged: () => void;
};

type OpenSheet = { kind: 'assign' } | { kind: 'date' | 'remove'; section: SectionOfDeck };

const isPast = (date: string | null) => date !== null && date < localDay(new Date());

const examText = (date: string | null) =>
  date === null ? 'Sin fecha de examen' : `${isPast(date) ? 'El examen fue el' : 'Examen el'} ${formatDisplayDate(date)}`;

export function DeckAssignments({ db, scope, deck, client, onDeckChanged }: Props) {
  const { sections, busy, problem, done, clearProblem, assign, setExamDate, unassign } = useAssignments({
    db, scope, subjectId: deck.subjectId, client, onDeckChanged,
  });
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [date, setDate] = useState<string | null>(null);
  if (!sections) return null;

  const assigned = sections.filter((s) => s.isAssigned);
  const free = sections.filter((s) => !s.isAssigned);
  const selected = free.filter((s) => chosen.includes(s.sectionId));

  const open = (next: OpenSheet) => {
    clearProblem();
    setChosen(free.length === 1 ? [free[0].sectionId] : []);
    setDate(next.kind === 'date' ? next.section.examDate : null);
    setSheet(next);
  };
  const close = () => {
    clearProblem();
    setSheet(null);
  };
  const closeIf = async (work: Promise<boolean>) => {
    if (await work) setSheet(null);
  };
  const toggle = (id: number) => setChosen((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  /** A saved date that already passed is not a mistake of the teacher. */
  const savedDate = sheet?.kind === 'date' ? sheet.section.examDate : null;
  const dateField = (
    <View style={styles.date}>
      <DateField label="Fecha de examen (opcional)" value={date} onChange={setDate} minimumDate={new Date()} />
      <FieldError message={isPast(date) && date !== savedDate ? 'La fecha del examen no puede estar en el pasado.' : undefined} />
    </View>
  );
  const notice = problem ? <Notice tone="error" message={problem} /> : null;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={typography.label}>
        Tus secciones
      </Text>
      {sections.length === 0 ? (
        <Text style={typography.secondary}>{`No tienes secciones de ${deck.subjectName}: no puedes asignar este mazo.`}</Text>
      ) : (
        <>
          {assigned.length === 0 ? <Text style={typography.secondary}>Aún no lo has asignado a ninguna.</Text> : null}
          {assigned.map((section) => (
            <View key={section.sectionId} style={styles.row}>
              <View accessible style={styles.text}>
                <Text style={typography.body}>{section.name}</Text>
                <Text style={typography.secondary}>{examText(section.examDate)}</Text>
              </View>
              <View style={styles.pills}>
                <PillButton
                  label={section.examDate ? 'Cambiar fecha' : 'Poner fecha'}
                  accessibilityLabel={`${section.examDate ? 'Cambiar' : 'Poner'} la fecha de examen de ${section.name}`}
                  disabled={busy}
                  onPress={() => open({ kind: 'date', section })}
                />
                <PillButton
                  label="Quitar"
                  accessibilityLabel={`Quitar el mazo de ${section.name}`}
                  disabled={busy}
                  onPress={() => open({ kind: 'remove', section })}
                />
              </View>
            </View>
          ))}
          {done ? (
            <View accessibilityLiveRegion="polite">
              <Notice message={done} />
            </View>
          ) : null}
          {/* The sheet was closed while it was being sent. */}
          {sheet ? null : notice}
          {free.length > 0 ? (
            <Button3D label="Asignar mazo" tone="amber" disabled={busy} onPress={() => open({ kind: 'assign' })} />
          ) : null}
          <Text style={typography.secondary}>Asignar, cambiar la fecha y quitar requieren conexión a internet.</Text>
        </>
      )}

      <Sheet visible={sheet?.kind === 'assign'} title="Asignar mazo" onClose={close}>
        {deck.visibility === 'private' ? (
          <Notice message="Este mazo es privado. Al asignarlo, lo verán las personas de tus secciones de esta materia." />
        ) : null}
        <Text style={typography.body}>Elige una o varias secciones.</Text>
        {free.map((s) => (
          <OptionRow key={s.sectionId} kind="checkbox" title={s.name} selected={chosen.includes(s.sectionId)} onPress={() => toggle(s.sectionId)} />
        ))}
        {dateField}
        {date ? <TextLink label="Dejar sin fecha" onPress={() => setDate(null)} /> : null}
        {done && problem ? <Notice message={done} /> : null}
        {notice}
        <Button3D
          label={busy ? 'Asignando…' : 'Asignar'}
          tone="amber"
          disabled={busy || selected.length === 0 || isPast(date)}
          accessibilityHint={selected.length === 0 ? 'Elige al menos una sección' : undefined}
          onPress={() => void closeIf(assign(selected, date))}
        />
      </Sheet>

      {sheet && sheet.kind !== 'assign' ? (
        <Sheet
          visible
          title={sheet.kind === 'date' ? `Examen de ${sheet.section.name}` : `¿Quitar el mazo de ${sheet.section.name}?`}
          onClose={close}
        >
          {sheet.kind === 'date' ? (
            <>
              {dateField}
              {notice}
              <Button3D
                label={busy ? 'Guardando…' : 'Guardar fecha'}
                tone="amber"
                disabled={busy || !date || isPast(date) || date === sheet.section.examDate}
                onPress={() => void closeIf(setExamDate(sheet.section, date))}
              />
              {sheet.section.examDate ? (
                <Button3D label="Quitar fecha" size="secondary" tone="dark" disabled={busy} onPress={() => void closeIf(setExamDate(sheet.section, null))} />
              ) : null}
            </>
          ) : (
            <>
              <Text style={typography.body}>
                Los estudiantes de la sección dejarán de verlo entre sus mazos asignados y en su repaso, salvo quienes lo agregaron
                por su cuenta. Su progreso se conserva: si lo vuelves a asignar, siguen donde quedaron.
              </Text>
              {notice}
              <Button3D label="Conservar" disabled={busy} onPress={close} />
              <Button3D label={busy ? 'Quitando…' : 'Quitar mazo'} size="secondary" tone="dark" disabled={busy} onPress={() => void closeIf(unassign(sheet.section))} />
            </>
          )}
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { gap: 10, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, backgroundColor: colors.surface },
  text: { gap: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  date: { gap: 6 },
});
