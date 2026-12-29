// Pantalla 24 · Panel docente (RF-24, RF-08, CU-07, CU-17): the teacher's sections as tabs, average
// mastery per unit, decks waiting for endorsement and "Nueva evaluación" (screen 30).
// Visual reference: design/pantallas_png/24_Panel_docente.png
import { type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { TabSwitch } from '../../components/TabSwitch';
import type { SectionSummary } from '../../services/api/teacher';
import type { ArchivedTerm } from './localSections';
import { EmptyState, LoadGate, OutdatedNotice, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { plural } from './texts';
import { UnitAverages } from './UnitAverages';

type Props = {
  client: TeacherClient;
  teacherName: string;
  institutionName: string;
  /** Only asked when there is no current section: why they are not here. */
  readArchived: () => Promise<ArchivedTerm | null>;
  /** Opens Secciones archivadas. */
  onArchived: () => void;
  onOpenSection: (sectionId: number) => void;
  onNewAssessment: (sectionId: number) => void;
  /** Opens the decks waiting for endorsement in that section. */
  onReviewDecks: (sectionId: number) => void;
  /** Opens Reportes y tarjetas problemáticas (29), of every section. */
  onReports: () => void;
  /** Changes when the person is back on this tab: the counters may be old. */
  visits?: number;
  /** At the right of the title. */
  action?: ReactNode;
};

export function TeacherDashboardScreen(props: Props) {
  const { client, teacherName, institutionName, readArchived, onArchived, onOpenSection, onNewAssessment, onReviewDecks, onReports, visits, action } = props;
  const { state, outdated, reload } = useLoad(async () => {
    const sections = await client.sections();
    return { sections, archived: sections.length === 0 ? await readArchived().catch(() => null) : null };
  }, visits);
  const [selected, setSelected] = useState<string | null>(null);

  const subjectOf = (sections: SectionSummary[]) =>
    sections.find((s) => String(s.sectionId) === selected) ?? sections[0];
  const title = state.status === 'ready' && state.data.sections.length > 0 ? subjectOf(state.data.sections).subjectName : 'Panel docente';

  return (
    <TeacherFrame title={title} subtitle={`Prof. ${teacherName} · ${institutionName}`} inTabs action={action}>
      <LoadGate state={state} onRetry={reload}>
        {({ sections, archived }) => {
          if (sections.length === 0) {
            if (archived) return <Archived term={archived} onOpen={onArchived} />;
            return (
              <EmptyState
                title="Aún no tienes secciones"
                message="Cuando tu institución te asigne una sección, aparecerá aquí."
              />
            );
          }
          const current = subjectOf(sections);
          const manySubjects = new Set(sections.map((s) => s.subjectCode)).size > 1;
          return (
            <>
              <OutdatedNotice reason={outdated} onRetry={reload} />
              {sections.length > 1 ? (
                <TabSwitch
                  accessibilityLabel="Tus secciones"
                  tabs={sections.map((s) => ({
                    key: String(s.sectionId),
                    label: manySubjects ? `${s.subjectCode} · ${s.sectionName}` : s.sectionName,
                  }))}
                  value={String(current.sectionId)}
                  onChange={setSelected}
                />
              ) : (
                <Text style={t.onDarkSecondary}>{current.sectionName}</Text>
              )}
              <SectionCard section={current} onOpen={() => onOpenSection(current.sectionId)} />
              {current.pendingEndorsementCount > 0 ? (
                <Card3D tone="amber">
                  <View style={t.row}>
                    <View style={t.grow}>
                      <Text style={t.onLightStrong}>
                        {plural(current.pendingEndorsementCount, 'mazo de estudiantes', 'mazos de estudiantes')}
                      </Text>
                      <Text style={t.onLight}>{current.pendingEndorsementCount === 1 ? 'Espera tu aval' : 'Esperan tu aval'}</Text>
                    </View>
                    <Button3D label="Revisar" size="secondary" tone="dark" onPress={() => onReviewDecks(current.sectionId)} />
                  </View>
                </Card3D>
              ) : null}
              <Button3D label="Nueva evaluación" tone="amber" onPress={() => onNewAssessment(current.sectionId)} />
              <Button3D label="Reportes y tarjetas problemáticas" size="secondary" tone="dark" onPress={onReports} />
            </>
          );
        }}
      </LoadGate>
    </TeacherFrame>
  );
}

/** They had sections: the term closed, or somebody archived them. */
function Archived({ term, onOpen }: { term: ArchivedTerm; onOpen: () => void }) {
  return (
    <>
      <EmptyState
        title={term.isClosed ? `El lapso ${term.name} cerró` : 'Tus secciones están archivadas'}
        message="Las notas de sus evaluaciones siguen en Secciones archivadas. Cuando tu institución te asigne una sección nueva, aparecerá aquí."
      />
      <Button3D label="Ver secciones archivadas" onPress={onOpen} />
    </>
  );
}

function SectionCard({ section, onOpen }: { section: SectionSummary; onOpen: () => void }) {
  return (
    <Card3D>
      <View style={t.cardBody}>
        <Text style={t.onLightSecondary}>
          {`Lapso ${section.termName} · ${plural(section.activeCount, 'inscrito', 'inscritos')}`}
          {section.pendingCount > 0 ? ` · ${section.pendingCount} por confirmar` : ''}
        </Text>
        <UnitAverages units={section.units} />
        <Button3D label="Ver sección" size="secondary" tone="dark" onPress={onOpen} style={styles.open} />
      </View>
    </Card3D>
  );
}

const styles = StyleSheet.create({
  open: { alignSelf: 'flex-start', marginTop: 4 },
});
