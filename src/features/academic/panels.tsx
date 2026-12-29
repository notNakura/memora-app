// Presentational pieces of Gestión académica (35). Each panel stands alone so a wide web layout
// can place them side by side later; the phone stacks them.
// Visual reference: design/pantallas_png/35_Gestion_academica.png
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { Confirmation } from '../../components/Confirmation';
import { tapFeedback } from '../../components/feedback';
import { formatDisplayDate } from '../../components/form/DateField';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import { useCopy } from '../../components/useCopy';
import type { PendingTeacher, Section, Subject, Term, Unit } from '../../services/api/academic';
import { colors, fonts, radius, spacing } from '../../theme';
import { consequence } from '../requests/RequestReview';
import { plural } from '../teacher/texts';
import { PillButton } from './parts';

export const pendingTitle = (count: number) =>
  count === 1 ? '1 profesor por confirmar' : `${count} profesores por confirmar`;

/** Amber banner of the design: "2 profesores por confirmar · Se registraron con rol de profesor · Revisar". */
export function PendingBanner({ count, onReview }: { count: number; onReview: () => void }) {
  if (count <= 0) return null;
  return (
    <Card3D tone="amber" contentStyle={styles.banner}>
      <View style={styles.bannerTexts}>
        <Text style={styles.bannerTitle}>{pendingTitle(count)}</Text>
        <Text style={styles.bannerText}>Se registraron con rol de profesor</Text>
      </View>
      <PillButton label="Revisar" onPress={onReview} />
    </Card3D>
  );
}

export function PendingTeachersList({
  teachers,
  busyId,
  onReview,
}: {
  teachers: PendingTeacher[];
  busyId: number | null;
  onReview: (t: PendingTeacher, decision: 'approve' | 'reject') => void;
}) {
  const [rejecting, setRejecting] = useState<number | null>(null);
  if (teachers.length === 0) return <Notice message="No hay profesores por confirmar." />;
  return (
    <View style={styles.list}>
      {teachers.map((t) => (
        <View key={t.membershipId} style={styles.row}>
          <View style={styles.rowTexts}>
            <Text style={styles.rowTitle}>{t.name}</Text>
            <Text style={styles.rowText}>{t.email}</Text>
          </View>
          <View style={styles.actions}>
            <PillButton
              label="Confirmar"
              tone="light"
              accessibilityLabel={`Confirmar a ${t.name}`}
              disabled={busyId === t.membershipId}
              onPress={() => onReview(t, 'approve')}
            />
            <PillButton
              label="Rechazar"
              tone="outline"
              accessibilityLabel={`Rechazar a ${t.name}`}
              disabled={busyId === t.membershipId}
              onPress={() => setRejecting(t.membershipId)}
            />
          </View>
          {rejecting === t.membershipId ? (
            <View style={styles.question}>
              <Confirmation
                title={`¿Rechazar a ${t.name}?`}
                message={consequence('reject', 1, 'la institución')}
                confirmLabel="Sí, rechazar"
                busy={busyId === t.membershipId}
                onConfirm={() => onReview(t, 'reject')}
                onCancel={() => setRejecting(null)}
              />
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

type TermBarProps = {
  term: Term;
  canManage: boolean;
  confirmingClose: boolean;
  busy: boolean;
  /** Why it could not be closed. */
  error: string | null;
  onEdit: () => void;
  onClose: () => void;
  onConfirmClose: () => void;
  onCancelClose: () => void;
  onReopen: () => void;
};

/** "Lapso 2026-II · Editar · Cerrar lapso" (what changes it is for the institution admin only). */
export function TermBar({
  term,
  canManage,
  confirmingClose,
  busy,
  error,
  onEdit,
  onClose,
  onConfirmClose,
  onCancelClose,
  onReopen,
}: TermBarProps) {
  const closed = term.status === 'closed';
  return (
    <View style={styles.termBox}>
      <View style={styles.termRow}>
        <Text style={styles.termName}>{`Lapso ${term.name}`}</Text>
        {closed ? <Text style={styles.chip}>Cerrado</Text> : null}
      </View>
      <Text style={styles.rowText}>{`Del ${formatDisplayDate(term.startsOn)} al ${formatDisplayDate(term.endsOn)}`}</Text>
      {canManage && !confirmingClose ? (
        <View style={styles.actions}>
          <PillButton label="Editar lapso" tone="outline" accessibilityLabel={`Editar lapso ${term.name}`} disabled={busy} onPress={onEdit} />
          <PillButton
            label={closed ? 'Reabrir lapso' : 'Cerrar lapso'}
            tone="outline"
            accessibilityLabel={`${closed ? 'Reabrir' : 'Cerrar'} lapso ${term.name}`}
            disabled={busy}
            onPress={closed ? onReopen : onClose}
          />
        </View>
      ) : null}
      {confirmingClose ? (
        <Confirmation
          title={`¿Cerrar el lapso ${term.name}?`}
          message="Al cerrar el lapso se archivan sus secciones y no se pueden abrir otras en él. Podrás reabrirlo después, pero cada sección se restaura aparte."
          confirmLabel="Sí, cerrar lapso"
          busy={busy}
          error={error}
          onConfirm={onConfirmClose}
          onCancel={onCancelClose}
        />
      ) : null}
    </View>
  );
}

type MissingProps = {
  /** Null when there is none. */
  term: Term | null;
  hasArea: boolean;
  hasSubjects: boolean;
  canManageTerms: boolean;
  /** Only who can create the areas has it. */
  onOpenAreas?: () => void;
  onNewTerm: () => void;
  onNewSubject: () => void;
};

/** A section needs an open term and a subject. */
export const canOpenSection = (term: Term | null, subjects: Subject[]) => term?.status === 'open' && subjects.length > 0;

/** In the place of the form of a new section: what is missing and where it is done. */
export function MissingForSection({ term, hasArea, hasSubjects, canManageTerms, onOpenAreas, onNewTerm, onNewSubject }: MissingProps) {
  const needsTerm = term?.status !== 'open';
  const why = term ? `El lapso ${term.name} está cerrado.` : 'Falta un lapso, el período en que se dicta la sección.';
  const how = canManageTerms
    ? term
      ? ' Reábrelo, elige otro o crea uno nuevo.'
      : ''
    : ' Lo crea o lo reabre el administrador de la institución.';
  if (!hasArea) {
    return (
      <>
        <Notice message="Falta un área: es donde se crean las materias y sus secciones." />
        {onOpenAreas ? <Button3D label="Ir a Áreas" tone="amber" onPress={onOpenAreas} /> : null}
      </>
    );
  }
  return (
    <>
      {needsTerm ? (
        <>
          <Notice message={`${why}${how}`} />
          {canManageTerms ? <Button3D label="Crear lapso" tone="amber" onPress={onNewTerm} /> : null}
        </>
      ) : null}
      {hasSubjects ? null : (
        <>
          <Notice message="Falta una materia: cada sección es de una." />
          <Button3D label="Crear materia" tone={needsTerm && canManageTerms ? 'dark' : 'amber'} onPress={onNewSubject} />
        </>
      )}
    </>
  );
}

const sectionDetail = (s: Section) =>
  s.teacherName ? `Prof. ${s.teacherName} · ${plural(s.studentCount, 'estudiante', 'estudiantes')}` : 'Sin profesor asignado';

export function SectionRow({ section, onPress }: { section: Section; onPress: () => void }) {
  const title = `${section.subjectCode} · ${section.name}`;
  const detail = sectionDetail(section);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, código ${section.joinCode}, ${detail}${section.isArchived ? ', archivada' : ''}`}
      accessibilityHint="Abre la sección para editarla"
      onPressIn={tapFeedback}
      onPress={onPress}
      style={({ pressed }) => [styles.row, section.isArchived && styles.archived, pressed && styles.pressed]}
    >
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowText}>{section.isArchived ? `${detail} · Archivada` : detail}</Text>
      </View>
      <Text style={styles.code}>{section.joinCode}</Text>
    </Pressable>
  );
}

/** The code of the open section, to give it to the group. `children`: what else can be done with it. */
export function SectionCode({ section, children }: { section: Section; children: ReactNode }) {
  const copy = useCopy(section.joinCode, 'el código de la sección');
  return (
    <View style={styles.codeBox}>
      <Text style={styles.codeLabel}>Código de ingreso</Text>
      <Text accessibilityLabel={`Código ${section.joinCode.split('').join(' ')}`} style={styles.bigCode}>
        {section.joinCode}
      </Text>
      <Text style={styles.codeLabel}>El enlace y el QR usan este mismo código.</Text>
      <View style={styles.actions}>
        <PillButton tone="light" {...copy} />
      </View>
      {children}
    </View>
  );
}

const unitName = (unit: Unit, subject: Subject) => `la unidad ${unit.number}, ${unit.name}, de ${subject.code}`;

export function SubjectCard({
  subject,
  busy,
  removing,
  error,
  onAddUnit,
  onEdit,
  onDelete,
  onEditUnit,
  onAskRemoveUnit,
  onRemoveUnit,
}: {
  subject: Subject;
  busy: boolean;
  /** The unit that is about to be removed. */
  removing: number | null;
  /** Why it could not be removed. */
  error: string | null;
  onAddUnit: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEditUnit: (unit: Unit) => void;
  /** Null: it is not removed. */
  onAskRemoveUnit: (unitId: number | null) => void;
  onRemoveUnit: (unit: Unit) => void;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.rowTitle}>{`${subject.code} · ${subject.name}`}</Text>
      {subject.units.length === 0 ? <Text style={styles.rowText}>Sin unidades</Text> : null}
      {subject.units.map((u) => (
        <View key={u.unitId} style={styles.unit}>
          <View style={styles.unitRow}>
            <Text style={[styles.rowText, styles.unitName]}>{`Unidad ${u.number} · ${u.name}`}</Text>
            <View style={styles.unitLinks}>
              <TextLink label="Editar" accessibilityLabel={`Editar ${unitName(u, subject)}`} onPress={() => onEditUnit(u)} />
              <TextLink label="Quitar" accessibilityLabel={`Quitar ${unitName(u, subject)}`} onPress={() => onAskRemoveUnit(u.unitId)} />
            </View>
          </View>
          {removing === u.unitId ? (
            <Confirmation
              title={`¿Quitar la unidad ${u.number}, ${u.name}?`}
              message={`Dejará de estar en ${subject.code} · ${subject.name}. Una unidad con tarjetas no se puede quitar.`}
              confirmLabel="Sí, quitar la unidad"
              busy={busy}
              error={error}
              onConfirm={() => onRemoveUnit(u)}
              onCancel={() => onAskRemoveUnit(null)}
            />
          ) : null}
        </View>
      ))}
      <View style={styles.actions}>
        <PillButton label="Nueva unidad" tone="light" accessibilityLabel={`Nueva unidad en ${subject.code}`} onPress={onAddUnit} />
        <PillButton label="Editar" tone="outline" accessibilityLabel={`Editar ${subject.code}`} onPress={onEdit} />
        <PillButton label="Eliminar" tone="outline" accessibilityLabel={`Eliminar ${subject.code}`} onPress={onDelete} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, paddingVertical: 16, paddingHorizontal: 18 },
  bannerTexts: { flex: 1, minWidth: 180 },
  bannerTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  bannerText: { fontFamily: fonts.body, fontSize: 13, color: colors.textOnLight },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    minHeight: 64,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  /** On its own line of the row. */
  question: { width: '100%' },
  archived: { opacity: 0.75 },
  pressed: { opacity: 0.85 },
  rowTexts: { flex: 1, minWidth: 160, gap: 2 },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  rowText: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
  code: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.appBackground,
    color: colors.textOnDark,
    fontFamily: fonts.displaySemi,
    fontSize: 14,
    letterSpacing: 1,
  },
  codeBox: { gap: 8 },
  codeLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  bigCode: { fontFamily: fonts.display, fontSize: 34, letterSpacing: 4, color: colors.textOnDark },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  termBox: { gap: 10 },
  termRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  termName: { fontFamily: fonts.displaySemi, fontSize: 17, color: colors.textOnDark },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.cream,
    color: colors.textOnLight,
    fontFamily: fonts.bodySemi,
    fontSize: 12,
  },
  card: {
    gap: 8,
    padding: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  unit: { gap: 8, paddingLeft: spacing.screenX / 2 },
  // With a large letter the two links go under the name.
  unitRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  unitLinks: { flexDirection: 'row', gap: 14 },
  unitName: { flexGrow: 1, flexShrink: 1, flexBasis: 150 },
});
