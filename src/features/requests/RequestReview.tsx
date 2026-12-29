// The people who wait to get in, to approve or reject several at once (RF-64, CU-37 7a): a section's in screen 27 and the
// institution's in screen 36. What is confirmed is a copy of the list made when it was asked, and exactly that is sent:
// requests that arrive meanwhile wait for the next decision.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Confirmation } from '../../components/Confirmation';
import { tapFeedback } from '../../components/feedback';
import { TextLink } from '../../components/TextLink';
import { colors, fonts, radius, sizes, typography } from '../../theme';

export type Decision = 'approve' | 'reject';
export type WaitingPerson = { id: number; name: string; detail: string; onRoster: boolean; tag: string };

type Props = {
  people: WaitingPerson[];
  /** Where they want to get in: "la sección". */
  place: string;
  busy: boolean;
  /** Receives the confirmed people and nobody else. */
  onDecide: (decision: Decision, ids: number[]) => Promise<unknown>;
  /** Offers to approve everyone at once. */
  canApproveAll?: boolean;
};

/** Rows shown before "Ver las N restantes" (mockup 27): with them, "Aprobar marcados" is in sight from the beginning. */
const FIRST_ROWS = 3;

const persons = (n: number) => (n === 1 ? '1 persona' : `${n} personas`);
const named = (people: WaitingPerson[]) => {
  const names = people.map((p) => p.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names[0];
};

/** What a decision about n people does. */
export function consequence(decision: Decision, n: number, place: string): string {
  const one = n === 1;
  return decision === 'approve'
    ? `${one ? 'Entrará' : 'Entrarán'} a ${place} y ${one ? 'le' : 'les'} avisaremos.`
    : `No ${one ? 'entrará' : 'entrarán'} a ${place} y ${one ? 'le' : 'les'} avisaremos. Podrá${one ? '' : 'n'} pedirlo otra vez con el código.`;
}

export function RequestReview({ people, place, busy, onDecide, canApproveAll = false }: Props) {
  const [marks, setMarks] = useState<number[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [asking, setAsking] = useState<{ decision: Decision; people: WaitingPerson[]; spared: number } | null>(null);

  // Someone marked may no longer be waiting: another administrator decided.
  const marked = people.filter((p) => marks.includes(p.id));
  const onRoster = people.filter((p) => p.onRoster);
  const outsiders = people.filter((p) => !p.onRoster);
  const rejectable = outsiders.filter((p) => !marks.includes(p.id));
  const toggle = (id: number) => setMarks((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const ask = (decision: Decision, about: WaitingPerson[], spared = 0) => setAsking({ decision, people: about, spared });

  if (asking) {
    const { decision, spared } = asking;
    const verb = decision === 'approve' ? 'aprobar' : 'rechazar';
    const n = asking.people.length;
    return (
      <Confirmation
        title={`¿${decision === 'approve' ? 'Aprobar' : 'Rechazar'} a ${persons(n)}?`}
        message={consequence(decision, n, place)}
        confirmLabel={`Sí, ${verb} a ${persons(n)}`}
        busy={busy}
        onConfirm={async () => {
          await onDecide(decision, asking.people.map((p) => p.id));
          setAsking(null);
        }}
        onCancel={() => setAsking(null)}
      >
        <Text style={typography.body}>{`${named(asking.people)}.`}</Text>
        {spared > 0 ? <Text style={typography.secondary}>{`No incluye a ${persons(spared)} que marcaste.`}</Text> : null}
      </Confirmation>
    );
  }

  const shown = showAll ? people : people.slice(0, FIRST_ROWS);
  return (
    <View style={styles.list}>
      {onRoster.length > 0 ? (
        <Button3D
          label={`Aprobar a ${onRoster.length} de la lista`}
          size="secondary"
          tone="dark"
          disabled={busy}
          onPress={() => ask('approve', onRoster)}
        />
      ) : null}
      {rejectable.length > 0 ? (
        <Button3D
          label={`Rechazar a ${rejectable.length} que no ${rejectable.length === 1 ? 'está' : 'están'} en la lista`}
          size="secondary"
          tone="dark"
          disabled={busy}
          onPress={() => ask('reject', rejectable, outsiders.length - rejectable.length)}
        />
      ) : null}
      {canApproveAll ? (
        <Button3D label={`Aprobar a todos (${people.length})`} size="secondary" tone="dark" disabled={busy} onPress={() => ask('approve', people)} />
      ) : null}
      <Text style={typography.body}>Toca a cada persona para marcarla. Después, usa los botones del final de la lista.</Text>
      {shown.map((p) => (
        <PersonRow key={p.id} person={p} marked={marks.includes(p.id)} onToggle={() => toggle(p.id)} />
      ))}
      {people.length > shown.length ? (
        <TextLink
          label={people.length - shown.length === 1 ? 'Ver la restante' : `Ver las ${people.length - shown.length} restantes`}
          tone="primary"
          onPress={() => setShowAll(true)}
          style={styles.center}
        />
      ) : null}
      <Button3D
        label={marked.length > 0 ? `Aprobar marcados (${marked.length})` : 'Aprobar marcados'}
        tone="amber"
        accessibilityHint={marked.length > 0 ? undefined : 'Primero marca a alguna persona de la lista'}
        disabled={busy || marked.length === 0}
        onPress={() => ask('approve', marked)}
      />
      {marked.length > 0 ? (
        <Button3D label={`Rechazar marcados (${marked.length})`} tone="dark" disabled={busy} onPress={() => ask('reject', marked)} />
      ) : null}
    </View>
  );
}

function PersonRow({ person, marked, onToggle }: { person: WaitingPerson; marked: boolean; onToggle: () => void }) {
  const { name, detail, tag, onRoster } = person;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: marked }}
      aria-checked={marked}
      accessibilityLabel={`${name}. ${detail}. ${tag}`}
      onPressIn={tapFeedback}
      onPress={onToggle}
      style={[styles.row, marked && styles.rowMarked]}
    >
      <View style={[styles.box, marked && styles.boxOn]}>{marked ? <Text style={styles.check}>✓</Text> : null}</View>
      <View style={styles.texts}>
        <Text style={[styles.name, marked && styles.onLight]}>{name}</Text>
        <Text style={[typography.secondary, marked && styles.onLight]}>{detail}</Text>
        <Text style={[styles.tag, onRoster ? styles.tagOnList : styles.tagOff]}>{tag}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  center: { alignSelf: 'center' },
  row: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    minHeight: sizes.minTouch,
    padding: 14,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  rowMarked: { backgroundColor: colors.cream, borderColor: colors.amber },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.inputBorder, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: colors.textOnLight, backgroundColor: colors.amber },
  check: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textOnLight },
  texts: { flex: 1 },
  name: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.textOnDark },
  onLight: { color: colors.textOnLight },
  tag: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, fontFamily: fonts.bodySemi, fontSize: 12 },
  tagOnList: { backgroundColor: colors.mint, color: colors.textOnLight },
  tagOff: { backgroundColor: colors.lilac, color: colors.textOnLight },
});
