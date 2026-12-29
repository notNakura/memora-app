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
import { Notice } from '../../components/Notice';
import { Surface3D } from '../../components/Surface3D';
import { TextLink } from '../../components/TextLink';
import type { User } from '../../services/api/client';
import { forSex } from '../../services/genderedText';
import { colors, depth, fonts, radius, sizes, spacing, typography } from '../../theme';
import type { AssessmentSummary } from '../assessments/assessmentList';
import { CurrentCard, PlanCard } from '../assessments/AssessScreen';
import type { Pending, PendingElsewhere } from '../assessments/pendingWork';
import type { ChallengeOffer } from '../challenge/challenge';
import { OfferCard } from '../challenge/OfferCard';
import { masteryText } from '../decks/masteryText';
import { plural } from '../review/reviewTexts';
import { useTabBarSpace } from '../shell/useTabBarSpace';
import { LoadGate, type Loaded, SectionTitle } from '../teacher/parts';
import type { TodayData, TodayDeck } from './todayData';
import { compositionText, DONE_TITLE, doneText, elsewhereText, examText, greeting, NO_DECKS, NO_DECKS_IN_SECTION, NO_MORE_REVIEWS, streakLabel, WELCOME_TITLE, withoutBreaks } from './todayTexts';

type Props = {
  user: Pick<User, 'firstNames' | 'sex' | 'memberships'>;
  /** `at`: when it was read; the greeting follows it. */
  state: Loaded<TodayData & { at: Date; challenge: ChallengeOffer | null; pending: Pending; elsewhere: PendingElsewhere[] }>;
  onRetry: () => void;
  onStart: () => void;
  /** Opens its rules, or goes on with it. */
  onOpenAssessment: (assessment: AssessmentSummary) => void;
  /** Why the last one could not be opened. */
  assessmentError: string | null;
  onStartPlan: (attemptId: string) => void;
  /** Makes the institution the active one and opens its Evaluar. */
  onOpenElsewhere: (institutionId: number) => void;
  onOpenProgress: () => void;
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

export function TodayScreen(props: Props) {
  const { user, state, onRetry, onStart, onOpenAssessment, assessmentError, onStartPlan, onOpenElsewhere, onOpenProgress, onAcceptChallenge, onPostponeChallenge } = props;
  const { onJoinSection, onOpenDeck, onOpenDecks, action, footer } = props;
  const paddingBottom = useTabBarSpace();
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom }]}>
        <View style={styles.column}>
          <View style={styles.top}>
            {state.status === 'ready' ? <StreakChip days={state.data.streakDays} onPress={onOpenProgress} /> : <View />}
            {action}
          </View>
          <LoadGate state={state} onRetry={onRetry}>
            {({ at, exam, review, summary, decks, hasNoDecks, inSection, challenge, pending, elsewhere }) => {
              const isPendingHere = pending.assessments.length + pending.results.length > 0;
              const isPending = isPendingHere || elsewhere.length > 0;
              return (
                <>
                  <View>
                    <Header
                      title={greeting(at, user.firstNames)}
                      detail={exam ? examText(exam.days, exam.subjectName) : null}
                      pose={summary && !hasNoDecks && !isPending ? 'resting' : 'hello'}
                    />
                    {summary ? (
                      <Message
                        title={isPending && !hasNoDecks ? NO_MORE_REVIEWS : forSex(hasNoDecks ? WELCOME_TITLE : DONE_TITLE, user.sex)}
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
                  {isPendingHere ? (
                    <View style={styles.pending}>
                      <SectionTitle>Pendiente en Evaluar</SectionTitle>
                      {assessmentError ? <Notice tone="error" message={assessmentError} /> : null}
                      {pending.assessments.map((a) => (
                        <CurrentCard key={a.assessmentId} assessment={a} now={at} onOpen={() => onOpenAssessment(a)} />
                      ))}
                      {pending.results.map((r) => (
                        <PlanCard key={r.attemptId} result={r} onStart={() => onStartPlan(r.attemptId)} />
                      ))}
                    </View>
                  ) : null}
                  {elsewhere.length ? (
                    <View style={styles.pending}>
                      <SectionTitle>Pendiente en otra institución</SectionTitle>
                      {elsewhere.map((other) => (
                        <ElsewhereCard
                          key={other.institutionId}
                          name={user.memberships.find((m) => m.institutionId === other.institutionId)?.institutionName ?? 'Otra institución'}
                          text={elsewhereText(other)}
                          onOpen={() => onOpenElsewhere(other.institutionId)}
                        />
                      ))}
                    </View>
                  ) : null}
                  {challenge ? <OfferCard offer={challenge} onAccept={onAcceptChallenge} onPostpone={onPostponeChallenge} /> : null}
                  {decks.length ? <Decks decks={decks} onOpen={onOpenDeck} onOpenAll={onOpenDecks} /> : null}
                  {hasNoDecks ? null : footer}
                </>
              );
            }}
          </LoadGate>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StreakChip({ days, onPress }: { days: number; onPress: () => void }) {
  const text = `Racha: ${streakLabel(days)}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={text} accessibilityHint="Abre tu progreso" onPressIn={tapFeedback} onPress={onPress}>
      {({ pressed }) => (
        <Surface3D tone="dark" depth={depth.button} radius={radius.pill} pressed={pressed} faceStyle={styles.streak}>
          <TodayIcon color={colors.amber} size={18} />
          <Text style={styles.streakText}>{text}</Text>
        </Surface3D>
      )}
    </Pressable>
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

function ElsewhereCard({ name, text, onOpen }: { name: string; text: string; onOpen: () => void }) {
  return (
    <Card3D tone="dark" contentStyle={styles.card}>
      <Text style={styles.elsewhereName}>{name}</Text>
      <Text style={styles.elsewhereText}>{`${text}. Al ir, pasas a esta institución.`}</Text>
      <Button3D label="Ir a Evaluar" accessibilityLabel={`Ir a Evaluar de ${name}`} size="secondary" onPress={onOpen} style={styles.action} />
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

function DeckTile({ deck, width, onPress }: { deck: TodayDeck; width: number; onPress: () => void }) {
  const { name, daysToExam, mastery } = deck;
  const exam = daysToExam === null ? null : examText(daysToExam);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, ...(exam ? [exam] : []), masteryText(deck)].join('. ')}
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
            <Text style={styles.percent}>{masteryText(deck)}</Text>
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
  pending: { gap: 12 },
  elsewhereName: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 21, color: colors.textOnDark },
  elsewhereText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnDark },
  decks: { gap: 8 },
  decksHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  decksTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.textOnDark },
  deckScroll: { marginHorizontal: -spacing.screenX },
  deckRow: { gap: 12, paddingHorizontal: spacing.screenX },
  tile: { flexGrow: 1 },
  tileFace: { gap: 8, paddingVertical: 16, paddingHorizontal: 18 },
  tileExam: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.amber },
  tileName: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  tileProgress: { gap: 8, marginTop: 'auto' },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.surfaceEdge },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.teal },
  percent: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textSecondaryOnDark },
});
