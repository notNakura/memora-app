// Pantalla 35 · Gestión académica (CU-03, CU-28; RF-03, RF-65, RF-67, RNF-13). "Selector de área,
// secciones con su profesor y código, y profesores por confirmar. El administrador de área solo ve su
// área y no tiene las opciones de lapso ni de usuarios; el de la institución también gestiona el lapso."
// The server already limits the areas to the caller's scope; this screen only hides what the role cannot do.
// Visual reference: design/pantallas_png/35_Gestion_academica.png
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Confirmation, NewCodeConfirmation } from '../../components/Confirmation';
import { SelectField } from '../../components/form/SelectField';
import { Notice } from '../../components/Notice';
import { Outcome } from '../../components/Outcome';
import { RevealScrollView } from '../../components/Reveal';
import { TabSwitch } from '../../components/TabSwitch';
import type {
  AcademicOverview,
  PendingTeacher,
  Section,
  SectionInput,
  Subject,
  Teacher,
  Term,
  Unit,
} from '../../services/api/academic';
import { colors, fonts, radius, spacing } from '../../theme';
import { errorMessage, useAction } from '../admin/useAction';
import { useTabBarSpace } from '../shell/useTabBarSpace';
import { useOnReturn } from '../shell/useVisits';
import type { AcademicClient } from './academicClient';
import { SectionForm, SubjectForm, TermForm, UnitForm } from './forms';
import {
  canOpenSection,
  MissingForSection,
  PendingBanner,
  PendingTeachersList,
  SectionCode,
  SectionRow,
  SubjectCard,
  TermBar,
} from './panels';
import { PillButton, Sheet } from './parts';

type Props = {
  client: AcademicClient;
  /** "Administrador" or "Administrador de área", shown before the institution name. */
  roleLabel: string;
  /** Opens Usuarios (36), where the institution admin confirms the teachers. An area admin confirms them here. */
  onOpenUsers?: () => void;
  /** Opens Áreas (34); only the institution admin has it. */
  onOpenAreas?: () => void;
  /** What to show at once: a first step chosen in Áreas (34). */
  open?: AcademicTarget;
  /** It is already on screen: coming back does not open it again. */
  onOpened?: () => void;
  /** Grows each time the person is back on this tab. */
  visits?: number;
  /** At the right of the title. */
  action?: ReactNode;
};

/** A form, or the list of sections. */
export type AcademicTarget = 'term' | 'subject' | 'section' | 'sections';

type Tab = 'subjects' | 'sections';

type SheetState =
  | { kind: 'newSection'; subjectId?: number }
  | { kind: 'section'; sectionId: number }
  /** `forSection`: it was missing for a new section, whose form comes next. */
  | { kind: 'newSubject'; forSection?: boolean }
  | { kind: 'editSubject'; subject: Subject }
  | { kind: 'deleteSubject'; subject: Subject }
  | { kind: 'newUnit'; subject: Subject }
  | { kind: 'editUnit'; subject: Subject; unit: Unit }
  | { kind: 'newTerm'; forSection?: boolean }
  | { kind: 'editTerm'; term: Term }
  | { kind: 'pending' };

const TARGET_SHEET: Record<AcademicTarget, SheetState | null> = {
  term: { kind: 'newTerm' },
  subject: { kind: 'newSubject' },
  section: { kind: 'newSection' },
  sections: null,
};

const TABS: { key: Tab; label: string }[] = [
  { key: 'subjects', label: 'Materias' },
  { key: 'sections', label: 'Secciones' },
];
const NO_AREAS = 'Todavía no hay áreas. Créalas en Áreas y administradores.';

/** The open term that starts last, otherwise the most recent one (the server sorts newest first). */
const defaultTerm = (terms: Term[]) => terms.find((t) => t.status === 'open') ?? terms[0] ?? null;

const byNumber = (a: Unit, b: Unit) => a.number - b.number;
const byStart = (a: Term, b: Term) => b.startsOn.localeCompare(a.startsOn);

export function AcademicScreen({ client, roleLabel, onOpenUsers, onOpenAreas, open, onOpened, visits = 0, action }: Props) {
  const { busy, result, errorAt, run, show, clear } = useAction();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [overview, setOverview] = useState<AcademicOverview | null>(null);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [areaId, setAreaId] = useState<number | null>(null);
  const [termId, setTermId] = useState<number | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tab, setTab] = useState<Tab>('sections');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [pending, setPending] = useState<PendingTeacher[] | null>(null);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  /** The area whose sections and subjects are on screen. */
  const [loadedArea, setLoadedArea] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removingUnit, setRemovingUnit] = useState<number | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);
  /** What the open section asks to confirm. */
  const [confirming, setConfirming] = useState<'code' | 'archive' | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [next, active] = await Promise.all([client.overview(), client.teachers()]);
      setOverview(next);
      setTeachers(active);
      setAreaId((current) => (next.areas.some((a) => a.areaId === current) ? current : (next.areas[0]?.areaId ?? null)));
      setTermId((current) => (next.terms.some((t) => t.termId === current) ? current : (defaultTerm(next.terms)?.termId ?? null)));
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [client]);

  useEffect(() => {
    load();
  }, [load]);
  // The areas and the people change in other tabs.
  useOnReturn(visits, () => void load());

  useEffect(() => {
    if (areaId === null) return;
    let cancelled = false;
    (async () => {
      try {
        const [list, subjectList] = await Promise.all([
          client.sections(areaId, termId ?? undefined),
          client.subjects(areaId),
        ]);
        if (cancelled) return;
        setSections(list);
        setSubjects(subjectList);
        setLoadedArea(areaId);
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, areaId, termId, visits, attempt]);

  useEffect(() => {
    if (!open) return;
    setTab(open === 'subject' ? 'subjects' : 'sections');
    setSheet(TARGET_SHEET[open]);
    onOpened?.();
  }, [open, onOpened]);

  const retry = () => {
    setAttempt((n) => n + 1);
    void load();
  };

  const closeSheet = () => {
    setSheet(null);
    setConfirming(null);
    clear();
  };
  const openSheet = (next: SheetState) => {
    clear();
    setSheet(next);
  };
  const ask = (what: 'code' | 'archive' | null) => {
    clear();
    setConfirming(what);
  };

  if (loadError && !overview) {
    return (
      <Screen>
        <Header roleLabel={roleLabel} institutionName={null} action={action} />
        <Notice tone="error" message={loadError} />
        <Button3D label="Reintentar" size="secondary" tone="dark" onPress={retry} />
      </Screen>
    );
  }
  if (!overview) {
    return (
      <Screen>
        <Header roleLabel={roleLabel} institutionName={null} action={action} />
        <Text style={styles.muted}>Cargando…</Text>
      </Screen>
    );
  }

  const canManageTerms = overview.canManageTerms;
  const term = overview.terms.find((t) => t.termId === termId) ?? null;
  const area = overview.areas.find((a) => a.areaId === areaId) ?? null;
  const isLoaded = loadedArea === areaId;
  const openSection = sheet?.kind === 'section' ? sections.find((s) => s.sectionId === sheet.sectionId) ?? null : null;

  const replaceSection = (next: Section) =>
    setSections((list) => list.map((s) => (s.sectionId === next.sectionId ? next : s)));
  const setArchived = async (s: Section, isArchived: boolean) => {
    const saved = await run('section', () => client.updateSection(s.sectionId, { isArchived }));
    if (!saved) return;
    replaceSection(saved);
    setConfirming(null);
    show('section', isArchived ? 'Archivamos la sección.' : 'Restauramos la sección.');
  };
  const renewCode = async (s: Section) => {
    const saved = await run('section', () => client.renewSectionCode(s.sectionId));
    if (!saved) return;
    replaceSection(saved);
    setConfirming(null);
    show('section', `Listo: el código nuevo es ${saved.joinCode}.`);
  };
  const replaceTerm = (next: Term) =>
    setOverview((o) => (o ? { ...o, terms: o.terms.map((t) => (t.termId === next.termId ? next : t)).sort(byStart) } : o));
  const changeUnits = (subject: Subject, change: (units: Unit[]) => Unit[]) =>
    setSubjects((list) => list.map((s) => (s.subjectId === subject.subjectId ? { ...s, units: change(s.units).sort(byNumber) } : s)));

  const openPending = async () => {
    openSheet({ kind: 'pending' });
    setPending(null);
    const list = await run('pending', () => client.pendingTeachers());
    if (list) setPending(list);
  };

  const review = (t: PendingTeacher, decision: 'approve' | 'reject') =>
    run('pending', async () => {
      setReviewingId(t.membershipId);
      try {
        await client.reviewTeacher(t.membershipId, decision);
      } finally {
        setReviewingId(null);
      }
      setPending((list) => (list ?? []).filter((p) => p.membershipId !== t.membershipId));
      setOverview((o) => (o ? { ...o, pendingTeacherCount: Math.max(0, o.pendingTeacherCount - 1) } : o));
      if (decision === 'approve') setTeachers(await client.teachers());
    });

  const setTermStatus = async (status: Term['status']) => {
    if (!term) return;
    const saved = await run('term', () => client.updateTerm(term.termId, { status }));
    if (!saved) return;
    replaceTerm(saved);
    // The server archives them with the term; reopening it does not bring them back.
    if (status === 'closed') setSections((list) => list.map((s) => ({ ...s, isArchived: true })));
    setConfirmingClose(false);
    show('term', status === 'closed' ? `Cerramos el lapso ${saved.name}.` : `Reabrimos el lapso ${saved.name}.`);
  };

  const removeUnit = async (subject: Subject, unit: Unit) => {
    const done = await run('unit', async () => {
      await client.deleteUnit(unit.unitId);
      return true;
    });
    if (!done) return;
    setRemovingUnit(null);
    changeUnits(subject, (units) => units.filter((u) => u.unitId !== unit.unitId));
    show('subjects', `Quitamos la unidad ${unit.number}, ${unit.name}, de ${subject.code}.`);
  };
  const removeSubject = async (subject: Subject) => {
    const done = await run('deleteSubject', async () => {
      await client.deleteSubject(subject.subjectId);
      return true;
    });
    if (!done) return;
    setSubjects((list) => list.filter((s) => s.subjectId !== subject.subjectId));
    setSheet(null);
    show('subjects', `Eliminamos ${subject.code} · ${subject.name}.`);
  };

  const saveSection = async (subjectId: number, input: SectionInput) => {
    if (openSection) {
      const { termId: _term, ...patch } = input;
      const saved = await client.updateSection(openSection.sectionId, patch);
      replaceSection(saved);
      closeSheet();
      show('sections', `Guardamos ${saved.subjectCode} · ${saved.name}.`);
    } else {
      const created = await client.createSection(subjectId, input);
      setSections((list) => [...list, created]);
      closeSheet();
      show('sections', `Creamos ${created.subjectCode} · ${created.name}. Su código es ${created.joinCode}: tócala para copiarlo.`);
    }
  };

  const toAreas = onOpenAreas
    ? () => {
        closeSheet();
        onOpenAreas();
      }
    : undefined;

  /** The open form or question. All of them are the same sheet, so one can follow another. */
  const sheetView = (now: SheetState): { title: string; label?: string; body: ReactNode } => {
    switch (now.kind) {
      case 'pending':
        return {
          title: 'Profesores por confirmar',
          body: (
            <>
              <Outcome result={result} at="pending" />
              {pending ? (
                <PendingTeachersList teachers={pending} busyId={reviewingId} onReview={review} />
              ) : busy ? (
                <Text style={styles.muted}>Cargando…</Text>
              ) : null}
            </>
          ),
        };
      case 'newSection':
        return {
          title: 'Nueva sección',
          label: 'Formulario de sección',
          body: !isLoaded ? (
            <Text style={styles.muted}>Cargando…</Text>
          ) : term && canOpenSection(term, subjects) ? (
            <SectionForm
              subjects={subjects}
              teachers={teachers}
              termId={term.termId}
              subjectId={now.subjectId}
              onSubmit={saveSection}
            />
          ) : (
            <MissingForSection
              term={term}
              hasArea={area !== null}
              onOpenAreas={toAreas}
              hasSubjects={subjects.length > 0}
              canManageTerms={canManageTerms}
              onNewTerm={() => openSheet({ kind: 'newTerm', forSection: true })}
              onNewSubject={() => openSheet({ kind: 'newSubject', forSection: true })}
            />
          ),
        };
      case 'section':
        if (!openSection) return { title: '', body: null };
        return {
          title: `${openSection.subjectCode} · ${openSection.name}`,
          label: 'Formulario de sección',
          body: (
            <>
              <SectionCode section={openSection}>
                {confirming === null ? (
                  <>
                    <View style={styles.actions}>
                      <PillButton label="Generar código nuevo" tone="outline" disabled={busy} onPress={() => ask('code')} />
                      <PillButton
                        label={openSection.isArchived ? 'Restaurar sección' : 'Archivar sección'}
                        tone="outline"
                        disabled={busy}
                        onPress={() => (openSection.isArchived ? void setArchived(openSection, false) : ask('archive'))}
                      />
                    </View>
                    <Outcome result={result} at="section" />
                  </>
                ) : null}
                {confirming === 'code' ? (
                  <NewCodeConfirmation
                    busy={busy}
                    error={errorAt('section')}
                    onConfirm={() => void renewCode(openSection)}
                    onCancel={() => ask(null)}
                  />
                ) : null}
                {confirming === 'archive' ? (
                  <Confirmation
                    title="¿Archivar la sección?"
                    message="Su código dejará de funcionar y saldrá del panel del profesor, que ya no podrá atender solicitudes ni crear evaluaciones en ella. Podrás restaurarla cuando quieras."
                    confirmLabel="Sí, archivar sección"
                    busy={busy}
                    error={errorAt('section')}
                    onConfirm={() => void setArchived(openSection, true)}
                    onCancel={() => ask(null)}
                  />
                ) : null}
              </SectionCode>
              <SectionForm
                key={openSection.sectionId}
                subjects={subjects}
                teachers={teachers}
                termId={openSection.termId}
                initial={openSection}
                onSubmit={saveSection}
              />
            </>
          ),
        };
      case 'newSubject':
        return {
          title: 'Nueva materia',
          body: area ? (
            <SubjectForm
              onSubmit={async (input) => {
                const created = await client.createSubject(area.areaId, input);
                setSubjects((list) => [...list, created]);
                if (now.forSection) return openSheet({ kind: 'newSection', subjectId: created.subjectId });
                closeSheet();
                show('subjects', `Creamos ${created.code} · ${created.name}.`);
              }}
            />
          ) : (
            <Text style={styles.muted}>{NO_AREAS}</Text>
          ),
        };
      case 'editSubject':
        return {
          title: 'Editar materia',
          body: (
            <SubjectForm
              initial={now.subject}
              onSubmit={async (input) => {
                const saved = await client.updateSubject(now.subject.subjectId, input);
                setSubjects((list) => list.map((s) => (s.subjectId === saved.subjectId ? saved : s)));
                closeSheet();
                show('subjects', `Guardamos ${saved.code} · ${saved.name}.`);
              }}
            />
          ),
        };
      case 'deleteSubject':
        return {
          title: 'Eliminar materia',
          body: (
            <>
              <Text style={styles.body}>
                {`Se eliminará ${now.subject.code} · ${now.subject.name} con sus unidades. Una materia con secciones o mazos no se puede eliminar.`}
              </Text>
              <Outcome result={result} at="deleteSubject" />
              <Button3D label="Sí, eliminar materia" disabled={busy} onPress={() => void removeSubject(now.subject)} />
            </>
          ),
        };
      case 'newUnit':
      case 'editUnit': {
        const unit = now.kind === 'editUnit' ? now.unit : null;
        return {
          title: unit ? 'Editar unidad' : 'Nueva unidad',
          body: (
            <UnitForm
              nextNumber={Math.max(0, ...now.subject.units.map((u) => u.number)) + 1}
              initial={unit}
              onSubmit={async (input) => {
                const saved = unit
                  ? await client.updateUnit(unit.unitId, input)
                  : await client.createUnit(now.subject.subjectId, input);
                changeUnits(now.subject, (units) => [...units.filter((u) => u.unitId !== saved.unitId), saved]);
                closeSheet();
                show('subjects', `Guardamos la unidad ${saved.number}, ${saved.name}, de ${now.subject.code}.`);
              }}
            />
          ),
        };
      }
      case 'newTerm':
        return {
          title: 'Nuevo lapso',
          body: (
            <TermForm
              onSubmit={async (input) => {
                const created = await client.createTerm(input);
                setOverview((o) => (o ? { ...o, terms: [created, ...o.terms].sort(byStart) } : o));
                setTermId(created.termId);
                if (now.forSection) return openSheet({ kind: 'newSection' });
                closeSheet();
                show('term', `Creamos el lapso ${created.name}.`);
              }}
            />
          ),
        };
      case 'editTerm':
        return {
          title: 'Editar lapso',
          body: (
            <TermForm
              initial={now.term}
              onSubmit={async (input) => {
                const saved = await client.updateTerm(now.term.termId, input);
                replaceTerm(saved);
                closeSheet();
                show('term', `Guardamos el lapso ${saved.name}.`);
              }}
            />
          ),
        };
    }
  };
  const shown = sheet ? sheetView(sheet) : null;

  return (
    <Screen>
      <Header roleLabel={roleLabel} institutionName={overview.institutionName} action={action} />

      {overview.areas.length === 0 ? (
        <>
          <Notice message={NO_AREAS} />
          {onOpenAreas ? <Button3D label="Ir a Áreas" size="secondary" tone="dark" onPress={onOpenAreas} /> : null}
        </>
      ) : overview.areas.length === 1 ? (
        <View accessible accessibilityLabel={`Área: ${overview.areas[0].name}`} style={styles.staticField}>
          <Text style={styles.fieldLabel}>Área</Text>
          <Text style={styles.fieldValue}>{overview.areas[0].name}</Text>
        </View>
      ) : (
        <View>
          <SelectField
            label="Área"
            value={areaId === null ? null : String(areaId)}
            options={overview.areas.map((a) => ({ value: String(a.areaId), label: a.name }))}
            onChange={(value) => setAreaId(Number(value))}
          />
        </View>
      )}

      <TabSwitch
        tabs={TABS}
        value={tab}
        accessibilityLabel="Gestión"
        onChange={(key) => {
          clear();
          setTab(key);
        }}
      />

      <PendingBanner count={overview.pendingTeacherCount} onReview={onOpenUsers ?? openPending} />

      {loadError ? (
        <>
          <Notice tone="error" message={loadError} />
          <Button3D label="Reintentar" size="secondary" tone="dark" onPress={retry} />
        </>
      ) : null}

      {overview.terms.length > 1 ? (
        <View>
          <SelectField
            label="Lapso"
            value={termId === null ? null : String(termId)}
            options={overview.terms.map((t) => ({
              value: String(t.termId),
              label: t.status === 'closed' ? `${t.name} (cerrado)` : t.name,
            }))}
            onChange={(value) => {
              setTermId(Number(value));
              setConfirmingClose(false);
              clear();
            }}
          />
        </View>
      ) : null}
      {term ? (
        <TermBar
          term={term}
          canManage={canManageTerms}
          confirmingClose={confirmingClose}
          busy={busy}
          error={errorAt('term')}
          onEdit={() => openSheet({ kind: 'editTerm', term })}
          onClose={() => {
            clear();
            setConfirmingClose(true);
          }}
          onConfirmClose={() => void setTermStatus('closed')}
          onCancelClose={() => setConfirmingClose(false)}
          onReopen={() => void setTermStatus('open')}
        />
      ) : (
        <Notice
          message={
            canManageTerms
              ? 'Todavía no hay lapsos. Crea el primero para abrir secciones.'
              : 'La institución todavía no tiene lapsos. Los crea el administrador de la institución.'
          }
        />
      )}
      {/* The open question says by itself why it could not be done. */}
      {confirmingClose ? null : <Outcome result={result} at="term" />}
      {canManageTerms ? (
        <PillButton label="Nuevo lapso" tone="outline" onPress={() => openSheet({ kind: 'newTerm' })} />
      ) : null}

      {area && tab === 'sections' ? (
        <View style={styles.list}>
          <Outcome result={result} at="sections" />
          {sections.length === 0 ? (
            <Text style={styles.muted}>
              {isLoaded || loadError ? `Todavía no hay secciones${term ? ' en este lapso' : ''}.` : 'Cargando…'}
            </Text>
          ) : null}
          {sections.map((s) => (
            <SectionRow key={s.sectionId} section={s} onPress={() => openSheet({ kind: 'section', sectionId: s.sectionId })} />
          ))}
          {/* Always here: without a term or a subject, it says what is missing. */}
          <Button3D label="Nueva sección" onPress={() => openSheet({ kind: 'newSection' })} />
        </View>
      ) : null}

      {area && tab === 'subjects' ? (
        <View style={styles.list}>
          <Outcome result={result} at="subjects" />
          {subjects.length === 0 ? (
            <Text style={styles.muted}>{isLoaded || loadError ? 'Todavía no hay materias en esta área.' : 'Cargando…'}</Text>
          ) : null}
          {subjects.map((s) => (
            <SubjectCard
              key={s.subjectId}
              subject={s}
              busy={busy}
              removing={removingUnit}
              error={errorAt('unit')}
              onAddUnit={() => openSheet({ kind: 'newUnit', subject: s })}
              onEdit={() => openSheet({ kind: 'editSubject', subject: s })}
              onDelete={() => openSheet({ kind: 'deleteSubject', subject: s })}
              onEditUnit={(unit) => openSheet({ kind: 'editUnit', subject: s, unit })}
              onAskRemoveUnit={(unitId) => {
                clear();
                setRemovingUnit(unitId);
              }}
              onRemoveUnit={(unit) => void removeUnit(s, unit)}
            />
          ))}
          <Button3D label="Nueva materia" onPress={() => openSheet({ kind: 'newSubject' })} />
        </View>
      ) : null}

      <Sheet visible={!!shown?.body} title={shown?.title ?? ''} accessibilityLabel={shown?.label} onClose={closeSheet}>
        {shown?.body}
      </Sheet>
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  const paddingBottom = useTabBarSpace();
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <RevealScrollView
        covered={paddingBottom}
        contentContainerStyle={[styles.content, { paddingBottom }]}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </RevealScrollView>
    </SafeAreaView>
  );
}

function Header({ roleLabel, institutionName, action }: { roleLabel: string; institutionName: string | null; action?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerTexts}>
        <Text style={styles.role}>{institutionName ? `${roleLabel} · ${institutionName}` : roleLabel}</Text>
        <Text accessibilityRole="header" style={styles.title}>
          Gestión académica
        </Text>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  // One column on the phone; the max width keeps it readable if a wide web layout opens it.
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingTop: 20,
    paddingHorizontal: spacing.screenX,
    gap: 20,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headerTexts: { flex: 1, gap: 4 },
  role: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.textOnDark },
  staticField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.inputBorder,
  },
  fieldLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  fieldValue: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  list: { gap: 10 },
  muted: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondaryOnDark },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.textOnDark },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
