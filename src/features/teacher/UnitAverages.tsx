// Average mastery of the section per unit (RF-24, CU-17): in Panel docente (24) and in «Rendimiento por tema», which opens
// from Mi sección (25) and has no mockup.
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import type { UnitMastery } from '../../services/api/teacher';
import { colors, fonts } from '../../theme';
import { Bar, EmptyState, LoadGate, TeacherFrame, teacherStyles as t, useLoad } from './parts';
import type { TeacherClient } from './teacherClient';
import { MASTERY_NOTE, percentLabel, percentText } from './texts';

/** On a white card. */
export function UnitAverages({ units }: { units: UnitMastery[] }) {
  return (
    <>
      <Text accessibilityRole="header" style={styles.title}>
        Dominio promedio por unidad
      </Text>
      <Text style={t.onLightSecondary}>{MASTERY_NOTE}</Text>
      {units.length === 0 ? <Text style={t.onLightSecondary}>Esta materia aún no tiene unidades.</Text> : null}
      {units.map((u) => {
        const name = `Unidad ${u.number} · ${u.name}`;
        return (
          <View key={u.unitId} style={styles.unit} accessible accessibilityLabel={`${name}: ${percentLabel(u.mastery)}`}>
            <View style={t.row}>
              <Text style={[t.onLight, t.grow]}>{name}</Text>
              <Text style={t.percent}>{percentText(u.mastery)}</Text>
            </View>
            <Bar value={u.mastery} tone={u.mastery !== null && u.mastery < 50 ? 'amber' : 'teal'} />
          </View>
        );
      })}
    </>
  );
}

export function UnitsScreen({ client, sectionId, onBack }: { client: TeacherClient; sectionId: number; onBack: () => void }) {
  const { state, reload } = useLoad(async () => (await client.sections()).find((s) => s.sectionId === sectionId) ?? null);
  const section = state.status === 'ready' ? state.data : null;
  return (
    <TeacherFrame title="Rendimiento por tema" subtitle={section ? `${section.subjectName} · ${section.sectionName}` : undefined} onBack={onBack}>
      <LoadGate state={state} onRetry={reload}>
        {(found) =>
          found ? (
            <>
              <Card3D>
                <View style={t.cardBody}>
                  <UnitAverages units={found.units} />
                </View>
              </Card3D>
              <Text style={t.onDarkSecondary}>
                Es el promedio de los estudiantes que ya repasaron tarjetas de cada unidad. Para ver el de uno solo, tócalo en Mi sección.
              </Text>
            </>
          ) : (
            <EmptyState title="No encontramos esta sección" message="Puede que la hayan archivado o que ya no la tengas asignada." />
          )
        }
      </LoadGate>
    </TeacherFrame>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnLight },
  unit: { gap: 6 },
});
