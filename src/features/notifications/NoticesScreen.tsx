// Pantalla 7 · Avisos (CU-30, RF-51, RF-56). Visual reference: design/pantallas_png/07_Avisos.png
// White cards are the notices not read yet, with a circle in the color of what they are about.
import type { ReactElement } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapFeedback } from '../../components/feedback';
import { AssessIcon, ProfileIcon, TodayIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { Surface3D } from '../../components/Surface3D';
import { TextLink } from '../../components/TextLink';
import type { Sex } from '../../services/api/client';
import { colors, depth, fonts, radius, spacing } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { ModerationIcon, UsersIcon } from '../shell/shellIcons';
import { EmptyState, LoadGate, type Loaded } from '../teacher/parts';
import { ChartIcon, CheckIcon, ShieldIcon } from './noticeIcons';
import { noticeText, noticeTime } from './noticeTexts';
import { groupNotices, type NoticeItem, type NoticeType } from './notices';

type Look = { Icon: (props: { color: string; size?: number }) => ReactElement; circle: string; ink: string };
const review: Look = { Icon: TodayIcon, circle: colors.amber, ink: colors.textOnLight };
const assessment: Look = { Icon: AssessIcon, circle: colors.teal, ink: colors.white };
const other = (Icon: Look['Icon']): Look => ({ Icon, circle: colors.mint, ink: colors.textOnLight });

/** Amber for reviews, teal for assessments and mint for the rest. */
const LOOKS: Record<NoticeType, Look> = {
  review_due: review,
  plan_reminder: review,
  new_assessment: assessment,
  assessment_closing: assessment,
  grade_published: { ...assessment, Icon: ChartIcon },
  report_update: other(CheckIcon),
  endorsement_update: other(ShieldIcon),
  leech_alert: other(ModerationIcon),
  membership_update: other(ProfileIcon),
  join_request: other(UsersIcon),
};
/** A new report is still to be attended: only the answer to one has the check. */
const lookOf = ({ type, link }: NoticeItem) =>
  type === 'report_update' && /^(reportes|moderacion)/.test(link ?? '') ? LOOKS.leech_alert : LOOKS[type];

type Props = {
  /** `at`: when they were read; the groups and the times follow it. */
  state: Loaded<{ notices: NoticeItem[]; at: Date }>;
  sex: Sex | null;
  onRetry: () => void;
  onOpen: (notice: NoticeItem) => void;
  onMarkAll: () => void;
  /** Why the last one could not be opened. */
  explained: { id: number; message: string } | null;
  onBack: () => void;
};

export function NoticesScreen({ state, sex, onRetry, onOpen, onMarkAll, explained, onBack }: Props) {
  const { notices, at } = state.status === 'ready' ? state.data : { notices: [], at: new Date() };
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <SectionList
        sections={groupNotices(notices, at)}
        keyExtractor={(notice) => String(notice.id)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title="Avisos" onBack={onBack} />
            {notices.some((notice) => !notice.isRead) ? <TextLink label="Marcar leídos" onPress={onMarkAll} /> : null}
          </View>
        }
        ListEmptyComponent={
          <LoadGate state={state} onRetry={onRetry}>
            {() => <EmptyState title="No tienes avisos" message="Aquí verás las novedades de tus secciones e instituciones: evaluaciones, notas, solicitudes y respuestas a tus reportes y mazos." />}
          </LoadGate>
        }
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={styles.group}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <NoticeCard notice={item} sex={sex} now={at} onPress={() => onOpen(item)} />
            {explained?.id === item.id ? <Notice tone="error" message={explained.message} /> : null}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

function NoticeCard({ notice, sex, now, onPress }: { notice: NoticeItem; sex: Sex | null; now: Date; onPress: () => void }) {
  const { isRead } = notice;
  const { title, body } = noticeText(notice, sex);
  // The dot goes with the time to the next line.
  const detail = `${body} ·\u00a0${noticeTime(notice.createdAt, now)}`;
  const { Icon, circle, ink } = lookOf(notice);
  const content = (
    <>
      <View style={[styles.circle, { backgroundColor: isRead ? colors.surfaceEdge : circle }]}>
        <Icon color={isRead ? colors.mint : ink} size={20} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, isRead && { color: colors.textOnDark }]}>{title}</Text>
        <Text style={[styles.detail, isRead && { color: colors.textSecondaryOnDark }]}>{detail}</Text>
      </View>
      {isRead ? null : <View style={styles.dot} />}
    </>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${isRead ? '' : 'No leído. '}${title}. ${detail}`}
      // Already read and with nothing to open: a tap does nothing.
      disabled={isRead && notice.link === null}
      onPressIn={tapFeedback}
      onPress={onPress}
    >
      {({ pressed }) =>
        isRead ? (
          <View style={[styles.card, styles.read, pressed && { opacity: 0.7 }]}>{content}</View>
        ) : (
          <Surface3D tone="white" depth={depth.button} radius={radius.field} pressed={pressed} faceStyle={styles.card}>
            {content}
          </Surface3D>
        )
      }
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  group: { marginTop: 20, marginBottom: 14, fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnDark },
  item: { gap: 8, marginBottom: 10 },
  card: { flexDirection: 'row', gap: 14, padding: 16 },
  read: { borderRadius: radius.field, borderWidth: 2, borderColor: colors.surfaceEdge, backgroundColor: colors.surface },
  circle: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.textOnLight },
  detail: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.textSecondaryOnLight },
  dot: { width: 10, height: 10, borderRadius: radius.pill, alignSelf: 'center', backgroundColor: colors.tealText },
});
