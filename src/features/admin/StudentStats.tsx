// "Estadísticas de los estudiantes" of Usuarios (36, RF-56, RNF-12): active students by sex and by age, folded until the
// administrator opens it. The server already sends the small groups without their count, so it never reaches the phone.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapFeedback } from '../../components/feedback';
import { ChevronDownIcon } from '../../components/icons';
import type { StatGroup } from '../../services/api/admin';
import { colors, fonts, radius, sizes, spacing, typography } from '../../theme';
import { plural } from '../review/reviewTexts';
import { LoadGate, useLoad } from '../teacher/parts';
import { adminStyles } from './AdminFrame';
import type { AdminService } from './adminService';
import { AGE_LABELS, HIDDEN_GROUPS, SEX_LABELS } from './adminText';

type Props = { service: Pick<AdminService, 'studentStats'> };

export function StudentStats({ service }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.box}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPressIn={tapFeedback}
        onPress={() => setOpen((v) => !v)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <Text style={styles.title}>Estadísticas de los estudiantes</Text>
        <View style={open && styles.up}>
          <ChevronDownIcon color={colors.textOnDark} />
        </View>
      </Pressable>
      {open ? <Content service={service} /> : null}
    </View>
  );
}

/** Loads each time the section is opened. */
function Content({ service }: Props) {
  const { state, reload } = useLoad(() => service.studentStats());
  return (
    <View style={styles.content}>
      <LoadGate state={state} onRetry={reload}>
        {({ stats }) => {
          if (stats.total === 0) return <Text style={adminStyles.muted}>Todavía no hay estudiantes activos.</Text>;
          const hidden = [...stats.sex, ...stats.age].some((g) => g.count === null);
          return (
            <>
              <Text style={adminStyles.strong}>{plural(stats.total, 'estudiante activo', 'estudiantes activos')}</Text>
              <Groups title="Por sexo" groups={stats.sex} labels={SEX_LABELS} total={stats.total} />
              <Groups title="Por edad" groups={stats.age} labels={AGE_LABELS} total={stats.total} />
              {hidden ? <Text style={adminStyles.muted}>{HIDDEN_GROUPS}</Text> : null}
            </>
          );
        }}
      </LoadGate>
    </View>
  );
}

type GroupsProps<G extends string> = { title: string; groups: StatGroup<G>[]; labels: Record<G, string>; total: number };

function Groups<G extends string>({ title, groups, labels, total }: GroupsProps<G>) {
  return (
    <View style={styles.groups}>
      <Text accessibilityRole="header" style={typography.label}>
        {title}
      </Text>
      {groups.map(({ group, count }) => (
        <View key={group} accessible accessibilityLabel={`${labels[group]}: ${count ?? 'cantidad oculta'}`} style={styles.group}>
          <View style={styles.line}>
            <Text style={styles.label}>{labels[group]}</Text>
            <Text style={count === null ? styles.hidden : styles.count}>{count ?? 'Oculta'}</Text>
          </View>
          {count === null ? null : (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(100 * count) / total}%` }]} />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.surfaceEdge },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: sizes.minTouch,
    paddingVertical: 12,
    paddingHorizontal: spacing.cardPadding,
  },
  pressed: { opacity: 0.7 },
  up: { transform: [{ rotate: '180deg' }] },
  title: { flexShrink: 1, fontFamily: fonts.bodySemi, fontSize: 16, color: colors.textOnDark },
  content: { gap: 16, paddingHorizontal: spacing.cardPadding, paddingBottom: spacing.cardPadding },
  groups: { gap: 10 },
  group: { gap: 6 },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: 15, color: colors.textOnDark },
  count: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  hidden: { fontFamily: fonts.body, fontSize: 15, color: colors.textSecondaryOnDark },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.appBackground, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.teal },
});
