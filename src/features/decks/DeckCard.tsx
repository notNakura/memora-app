// One deck of the lists of Mazos (17).
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import { ShieldCheckIcon } from '../../components/icons';
import { colors, fonts, radius } from '../../theme';
import { percentLabel, percentText, plural } from '../teacher/texts';
import type { DeckSummary } from './deckList';
import type { LockedUnit } from './lockedUnits';

function examText(days: number) {
  if (days === 0) return 'Examen hoy';
  if (days === 1) return 'Examen mañana';
  return `Examen en ${days} días`;
}

/** The own decks are recognised without the name, which the person may have chosen not to show (RF-55). */
export const authorText = ({ isOwn, authorName }: Pick<DeckSummary, 'isOwn' | 'authorName'>) =>
  isOwn ? 'Hecho por ti' : authorName ? `Hecho por ${authorName}` : null;

export const lockedText = ({ number, previous }: Pick<LockedUnit, 'number' | 'previous'>) =>
  `Unidad ${number} bloqueada hasta dominar la Unidad\u00a0${previous}`;

type Props = { deck: Omit<DeckSummary, 'deckId'>; highlighted: boolean; showMastery: boolean };

/** Read as a single sentence by screen readers. The first of the list is the white, highlighted one. */
export function DeckCard({ deck, highlighted, showMastery }: Props) {
  const details = [
    deck.subjectName,
    plural(deck.cardCount, 'tarjeta', 'tarjetas'),
    ...(deck.daysToExam === null ? [] : [examText(deck.daysToExam)]),
  ];
  const author = authorText(deck);
  // Only the next unit to open; the detail shows all of them.
  const locked = deck.lockedUnits.length > 0 ? lockedText(deck.lockedUnits[0]) : null;
  const label = [
    deck.name,
    ...details,
    ...(deck.isEndorsed ? ['Avalado por el profesor'] : []),
    ...(author ? [author] : []),
    ...(locked ? [locked] : []),
    ...(showMastery ? [`Dominio: ${percentLabel(deck.mastery)}`] : []),
  ].join('. ');
  const tone = highlighted ? onLight : onDark;
  return (
    <View accessible accessibilityLabel={label}>
      <Card3D tone={highlighted ? 'white' : 'dark'} contentStyle={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.name, { color: tone.name }]}>{deck.name}</Text>
          {showMastery ? <Text style={[styles.percent, { color: tone.percent }]}>{percentText(deck.mastery)}</Text> : null}
        </View>
        <Text style={[styles.details, { color: tone.details }]}>{details.join(' · ')}</Text>
        {deck.isEndorsed ? (
          <View style={styles.endorsement}>
            <ShieldCheckIcon color={tone.endorsed} size={16} />
            <Text style={[styles.endorsementText, { color: tone.endorsed }]}>
              {author ? `Avalado por el profesor · ${author.replace('Hecho', 'hecho')}` : 'Avalado por el profesor'}
            </Text>
          </View>
        ) : author ? (
          <Text style={[styles.details, { color: tone.details }]}>{author}</Text>
        ) : null}
        {locked ? <Text style={[styles.details, { color: tone.details }]}>{locked}</Text> : null}
        {showMastery ? (
          <View style={[styles.track, { backgroundColor: tone.track }]}>
            <View testID="mastery-fill" style={[styles.fill, { width: `${deck.mastery ?? 0}%` }]} />
          </View>
        ) : null}
      </Card3D>
    </View>
  );
}

const onLight = {
  name: colors.textOnLight,
  details: colors.textSecondaryOnLight,
  percent: colors.tealText,
  endorsed: colors.tealText,
  track: '#E3E6F0',
};
const onDark = {
  name: colors.textOnDark,
  details: colors.textSecondaryOnDark,
  percent: colors.textSecondaryOnDark,
  endorsed: colors.mint,
  track: colors.surfaceEdge,
};

const styles = StyleSheet.create({
  card: { paddingVertical: 18, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, fontFamily: fonts.display, fontSize: 20 },
  percent: { fontFamily: fonts.bodySemi, fontSize: 13 },
  details: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  endorsement: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  endorsementText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.teal },
});
