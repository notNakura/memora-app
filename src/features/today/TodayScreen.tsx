// Pantalla 6 · Inicio del estudiante (CU-10, RF-13, RF-22, RF-59).
// Visual reference: design/pantallas_png/06_Inicio_del_estudiante.png
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { PlayIcon, TodayIcon } from '../../components/icons';
import { Memo, type MemoPose } from '../../components/Memo';
import { Surface3D } from '../../components/Surface3D';
import { TextLink } from '../../components/TextLink';
import type { User } from '../../services/api/client';
import { forSex } from '../../services/genderedText';
import { colors, depth, fonts, radius, sizes, spacing, typography } from '../../theme';
import type { ChallengeOffer } from '../challenge/challenge';
import { OfferCard } from '../challenge/OfferCard';
import { plural } from '../review/reviewTexts';
import { useTabBarSpace } from '../shell/useTabBarSpace';
import { LoadGate, type Loaded } from '../teacher/parts';
import { percentLabel, percentText } from '../teacher/texts';
import type { TodayData, TodayDeck } from './todayData';
import { compositionText, DONE_TITLE, doneText, greeting, inDays, NO_DECKS, NO_DECKS_IN_SECTION, streakLabel, WELCOME_TITLE, withoutBreaks } from './todayTexts';

type Props = {
  user: Pick<User, 'firstNames' | 'sex'>;
  /** `at`: when it was read; the greeting follows it. */
  state: Loaded<TodayData & { at: Date; challenge: ChallengeOffer | null }>;
  onRetry: () => void;
  onStart: () => void;
  onAcceptChallenge: () => void;
  onPostponeChallenge: () => void;
  onJoinSection: () => void;
  onOpenDeck: (deckId: number) => void;
  onOpenDecks: () => void;
  /** At the right of the streak; also while it loads and when it fails. */
  action?: ReactNode;
  /** At the end, after the decks; not while there is nothing to study. */
  footer?: ReactNode;
};

export function TodayScreen({ user, state, onRetry, onStart, onAcceptChallenge, onPostponeChallenge, onJoinSection, onOpenDeck, onOpenDecks, action, footer }: Props) {
  const paddingBottom = useTabBarSpace();
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom }]}>
        <View style={styles.column}>
          <View style={styles.top}>
            {state.status === 'ready' ? <StreakChip days={state.data.streakDays} /> : <View />}
            {action}
          </View>
          <LoadGate state={state} onRetry={onRetry}>
            {({ at, exam, review, summary, decks, hasNoDecks, inSection, challenge }) => (
              <>
                <View>
                  <Header
                    title={greeting(at, user.firstNames)}
                    detail={exam ? `Examen de ${exam.subjectName} ${inDays(exam.days)}` : null}
                    pose={summary && !hasNoDecks ? 'resting' : 'hello'}
                  />
                  {summary ? (
                    <Message
                      title={forSex(hasNoDecks ? WELCOME_TITLE : DONE_TITLE, user.sex)}
                      text={!hasNoDecks ? doneText(summary) : inSection ? NO_DECKS_IN_SECTION : NO_DECKS}
                    >
                      {!hasNoDecks ? null : inSection ? (
                        <Button3D label="Ir a Mazos" size="secondary" tone="ink" onPress={onOpenDecks} style={styles.action} />
                      ) : (
                        <Button3D label="Unirme a una sección" size="secondary" tone="ink" onPress={onJoinSection} style={styles.action} />
                      )}
                    </Message>
                  ) : (
                    <ReviewCard review={review} onStart={onStart} />
                  )}
                </View>
                {challenge ? <OfferCard offer={challenge} onAccept={onAcceptChallenge} onPostpone={onPostponeChallenge} /> : null}
                {decks.length ? <Decks decks={decks} onOpen={onOpenDeck} onOpenAll={onOpenDecks} /> : null}
                {hasNoDecks ? null : footer}
              </>
            )}
          </LoadGate>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StreakChip({ days }: { days: number }) {
  return (
    <View accessible accessibilityLabel={`Racha de ${streakLabel(days)}`}>
      <Surface3D tone="dark" depth={depth.button} radius={radius.pill} faceStyle={styles.streak}>
        <TodayIcon color={colors.amber} size={18} />
        <Text style={styles.streakText}>{streakLabel(days)}</Text>
      </Surface3D>
    </View>
  );
}

/** Memo sits on the edge of the card below. */
function Header({ title, detail, pose }: { title: string; detail: string | null; pose: MemoPose }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerTexts}>
        <Text accessibilityRole="header" style={styles.greeting}>
          {title}
        </Text>
        {detail ? <Text style={styles.exam}>{detail}</Text> : null}
      </View>
      <Memo pose={pose} size={96} style={styles.memo} />
    </View>
  );
}

function ReviewCard({ review, onStart }: { review: TodayData['review']; onStart: () => void }) {
  const total = plural(review.total, 'tarjeta', 'tarjetas');
  const composition = compositionText(review);
  const parts = [
    { key: 'fresh', size: review.fresh, color: colors.appBackground },
    { key: 'difficult', size: review.difficult, color: colors.amber },
    { key: 'known', size: review.known, color: colors.teal },
  ].filter((part) => part.size > 0);
  return (
    <View>
      <View style={[styles.behind, { backgroundColor: colors.amber, transform: [{ translateX: 8 }, { translateY: -10 }, { rotate: '3deg' }] }]} />
      <View style={[styles.behind, { backgroundColor: colors.teal, transform: [{ translateX: 4 }, { translateY: -5 }, { rotate: '1.5deg' }] }]} />
      <Card3D contentStyle={styles.card}>
        <View accessible accessibilityLabel={`Repaso de hoy: ${total}. ${composition}`} style={styles.card}>
          <Text style={styles.cardLabel}>Repaso de hoy</Text>
          <Text style={styles.total}>{total}</Text>
          <View style={styles.bar}>
            {parts.map((part) => (
              <View key={part.key} testID={`part-${part.key}`} style={{ flex: part.size, minWidth: 8, borderRadius: radius.pill, backgroundColor: part.color }} />
            ))}
          </View>
          <Text style={styles.cardText}>{withoutBreaks(composition)}</Text>
        </View>
        <Button3D label="Empezar" size="secondary" tone="ink" icon={<PlayIcon color={colors.textOnDark} />} onPress={onStart} style={styles.action} />
      </Card3D>
    </View>
  );
}

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Card3D contentStyle={styles.card}>
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.cardText}>{text}</Text>
      {children}
    </Card3D>
  );
}

function Decks({ decks, onOpen, onOpenAll }: { decks: TodayDeck[]; onOpen: (deckId: number) => void; onOpenAll: () => void }) {
  // Wider with a larger system letter, so words are not cut in the middle.
  const width = 164 * Math.min(1.8, Math.max(1, useWindowDimensions().fontScale));
  return (
    <View style={styles.decks}>
      <View style={styles.decksHeader}>
        <Text accessibilityRole="header" style={styles.decksTitle}>
          Tus mazos
        </Text>
        <TextLink label="Ver todos" onPress={onOpenAll} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.deckScroll} contentContainerStyle={styles.deckRow}>
        {decks.map((deck) => (
          <DeckTile key={deck.deckId} deck={deck} width={width} onPress={() => onOpen(deck.deckId)} />
        ))}
      </ScrollView>
    </View>
  );
}

function DeckTile({ deck: { name, daysToExam, mastery }, width, onPress }: { deck: TodayDeck; width: number; onPress: () => void }) {
  const exam = daysToExam === null ? null : `Examen ${inDays(daysToExam)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, ...(exam ? [exam] : []), `Dominio: ${percentLabel(mastery)}`].join('. ')}
      onPressIn={tapFeedback}
      onPress={onPress}
      style={{ width }}
    >
      {({ pressed }) => (
        <Surface3D tone="dark" depth={depth.button} radius={radius.card} pressed={pressed} style={styles.tile} faceStyle={styles.tileFace}>
          {exam ? <Text style={styles.tileExam}>{exam}</Text> : null}
          <Text style={styles.tileName}>{name}</Text>
          <View style={styles.tileProgress}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${mastery ?? 0}%` }]} />
            </View>
            <Text style={styles.percent}>{percentText(mastery)}</Text>
          </View>
        </Surface3D>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, alignItems: 'center' },
  column: { width: '100%', maxWidth: 560, gap: spacing.block },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  streak: { minHeight: sizes.minTouch, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, flexGrow: 0 },
  streakText: { fontFamily: fonts.displaySemi, fontSize: 15, color: colors.textOnDark },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, zIndex: 1 },
  headerTexts: { flex: 1, gap: 4, paddingBottom: 26 },
  greeting: { ...typography.title, fontSize: 28 },
  exam: { fontFamily: fonts.body, fontSize: 17, lineHeight: 23, color: colors.textSecondaryOnDark },
  memo: { marginBottom: -12, marginRight: 8 },
  behind: { position: 'absolute', top: 0, left: 0, right: 0, bottom: depth.card, borderRadius: radius.card },
  card: { gap: 6 },
  cardLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnLight },
  cardText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  total: { fontFamily: fonts.display, fontSize: 40, color: colors.textOnLight },
  bar: { flexDirection: 'row', gap: 4, height: 8, marginTop: 4 },
  messageTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.textOnLight },
  action: { alignSelf: 'flex-start', marginTop: 10 },
  decks: { gap: 8 },
  decksHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  decksTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.textOnDark },
  deckScroll: { marginHorizontal: -spacing.screenX },
  deckRow: { gap: 12, paddingHorizontal: spacing.screenX },
  tile: { flexGrow: 1 },
  tileFace: { gap: 8, paddingVertical: 16, paddingHorizontal: 18 },
  tileExam: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.amber },
  tileName: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  tileProgress: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 'auto' },
  track: { flex: 1, height: 6, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.surfaceEdge },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.teal },
  percent: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textSecondaryOnDark },
});
