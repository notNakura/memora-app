// Pantalla 29 · Reportes y tarjetas problemáticas (CU-26, RF-15, RF-43), for the author of a deck and the teacher of the
// sections that study it. The mockup names who reported; the application never does (Issue #64).
// Visual reference: design/pantallas_png/29_Reportes_y_tarjetas_problematicas.png
import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { TabSwitch } from '../../components/TabSwitch';
import { type ProblemCard, type ReportedCard, type Reports, RESPONSE_MAX } from '../../services/api/reports';
import { colors, fonts, radius, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { spokenFront } from '../review/cardContent';
import { EmptyState, OutdatedNotice } from '../teacher/parts';
import { daysAgoText, plural, shortDate } from '../teacher/texts';
import { answerText, REASONS } from './reportCard';
import type { useDismiss } from './useDismiss';

type Tab = 'reports' | 'problems';
type AnyCard = ReportedCard | ProblemCard;

export const REPORTS_TEXTS = {
  effect: 'Al corregir una tarjeta se actualiza para todos y se conserva el progreso. Quien la reportó recibe un aviso con la respuesta.',
  effectOnProblems: 'Al corregir una tarjeta se actualiza para todos y se conserva el progreso. Sigue en esta lista, porque los fallos no se borran.',
  onlyAuthor: 'Solo quien hizo el mazo puede corregir la tarjeta o descartar un reporte.',
  inappropriate: 'El contenido inapropiado lo atiende el administrador de la institución.',
  stillOpen: 'Su reporte sigue aquí aunque corrijas la tarjeta.',
  noLonger: 'La tarjeta de ese aviso ya no tiene nada por atender.',
};

type Props = {
  data: Reports;
  /** The card of the notice that opened the screen. */
  wanted: number | null;
  dismissal: ReturnType<typeof useDismiss>;
  outdated: string | null;
  onRefresh: () => void;
  /** Opens Editar mazo (19) on that card. */
  onCorrect: (deckId: number, cardId: number) => void;
};

export function ReportsScreen({ data, wanted, dismissal, outdated, onRefresh, onCorrect }: Props) {
  const { reports, problemCards } = data;
  const has = (cards: AnyCard[]) => cards.some((c) => c.cardId === wanted);
  const [tab, setTab] = useState<Tab>(() => (!has(reports) && has(problemCards) ? 'problems' : 'reports'));
  const [chosen, setChosen] = useState(wanted);
  // Attending the card of the notice takes it off the list: that is not news.
  const [missing] = useState(() => wanted !== null && !has(reports) && !has(problemCards));
  const { message, asking, ask } = dismissal;
  const listed: AnyCard[] = tab === 'reports' ? reports : problemCards;
  // The card of the notice goes first: further down, nobody would see that it is open.
  const cards = [...listed.filter((c) => c.cardId === wanted), ...listed.filter((c) => c.cardId !== wanted)];
  const open = cards.find((c) => c.cardId === chosen) ?? cards[0];

  return (
    <>
      <TabSwitch<Tab>
        accessibilityLabel="Reportes o tarjetas problemáticas"
        tabs={[
          { key: 'reports', label: `Errores (${reports.length})` },
          { key: 'problems', label: `Problemáticas (${problemCards.length})` },
        ]}
        value={tab}
        onChange={setTab}
      />
      {missing ? <Notice message={REPORTS_TEXTS.noLonger} /> : null}
      {message && !asking ? <Notice tone={message.tone} message={message.text} /> : null}
      <OutdatedNotice reason={outdated} onRetry={onRefresh} />
      {cards.length === 0 ? <Empty tab={tab} /> : null}
      {cards.map((card) =>
        card === open ? (
          <OpenCard key={card.cardId} card={card} onCorrect={onCorrect} onDismiss={ask} />
        ) : (
          <ClosedCard key={card.cardId} card={card} onOpen={() => setChosen(card.cardId)} />
        ),
      )}
      {cards.length > 0 ? <Text style={styles.effect}>{tab === 'reports' ? REPORTS_TEXTS.effect : REPORTS_TEXTS.effectOnProblems}</Text> : null}
      <DismissSheet dismissal={dismissal} />
    </>
  );
}

const Empty = ({ tab }: { tab: Tab }) =>
  tab === 'reports' ? (
    <EmptyState title="No hay reportes por atender" message="Aquí verás los errores que reporten en las tarjetas de tus mazos y de los asignados a tus secciones." />
  ) : (
    <EmptyState title="No hay tarjetas problemáticas" message="Aquí verás las tarjetas que alguien ha fallado 8 veces o más. Suelen necesitar una pregunta más clara." />
  );

const reasonText = ({ reason, daysAgo }: ReportedCard['reports'][number]) =>
  `${REASONS.find((r) => r.reason === reason)?.label ?? 'Error'} · ${daysAgoText(daysAgo).toLowerCase()}`;
/** What brings the card here. */
const headline = (card: AnyCard) =>
  'reports' in card ? reasonText(card.reports[0]) : `${plural(card.studentCount, 'estudiante la ha', 'estudiantes la han')} fallado 8 veces o más`;

function ClosedCard({ card, onOpen }: { card: AnyCard; onOpen: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: false }}
      accessibilityLabel={`${headline(card)}. ${spokenFront(card.front)}`}
      onPressIn={tapFeedback}
      onPress={onOpen}
      style={({ pressed }) => [styles.closed, pressed && styles.pressed]}
    >
      <Text style={styles.closedReason}>{headline(card)}</Text>
      <Text style={typography.bodyStrong}>{card.front}</Text>
      <Text style={typography.secondary}>{card.deck.name}</Text>
    </Pressable>
  );
}

type OpenProps = { card: AnyCard; onCorrect: Props['onCorrect']; onDismiss: (card: ReportedCard) => void };

function OpenCard({ card, onCorrect, onDismiss }: OpenProps) {
  const reported = 'reports' in card ? card : null;
  const inappropriate = reported?.reports.some((r) => r.reason === 'inappropriate');
  return (
    <Card3D contentStyle={styles.open}>
      {reported ? null : <Text style={styles.reason}>{headline(card)}</Text>}
      {reported?.reports.map((report, i) => (
        <View key={i} style={styles.report}>
          <Text style={styles.reason}>{reasonText(report)}</Text>
          {report.description ? <Text style={styles.quote}>{`«${report.description}»`}</Text> : null}
        </View>
      ))}
      <Text accessibilityRole="header" accessibilityLabel={spokenFront(card.front)} style={styles.front}>
        {card.front}
      </Text>
      <Small>{`Respuesta actual: ${answerText(card.type, card.back)}`}</Small>
      <Small>
        {[
          card.deck.name,
          ...(reported && reported.reporterCount > 1 ? [`${reported.reporterCount} personas la reportaron`] : []),
          ...(card.version > 1 ? [`Última edición: ${shortDate(localDate(card.updatedAt))}`] : []),
        ].join(' · ')}
      </Small>
      {inappropriate ? <Small>{`${REPORTS_TEXTS.inappropriate}${card.isOwn ? ` ${REPORTS_TEXTS.stillOpen}` : ''}`}</Small> : null}
      {card.isOwn ? (
        <View style={styles.actions}>
          {reported?.canDismiss ? <Button3D label="Descartar" size="secondary" tone="paper" onPress={() => onDismiss(reported)} style={styles.action} /> : null}
          <Button3D label="Corregir tarjeta" size="secondary" tone="ink" onPress={() => onCorrect(card.deck.deckId, card.cardId)} style={styles.action} />
        </View>
      ) : (
        <Small>{REPORTS_TEXTS.onlyAuthor}</Small>
      )}
    </Card3D>
  );
}

const Small = ({ children }: { children: ReactNode }) => <Text style={styles.small}>{children}</Text>;

/** The day it is here at that moment. */
function localDate(utc: string) {
  const at = new Date(/Z$/.test(utc) ? utc : `${utc}Z`);
  return `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
}

function DismissSheet({ dismissal }: Pick<Props, 'dismissal'>) {
  const { asking, response, busy, message } = dismissal;
  return (
    <Sheet visible={asking !== null} title="¿Descartar el reporte?" onClose={dismissal.close}>
      <Text style={typography.body}>La tarjeta queda como está. Quien la reportó recibe un aviso con tu respuesta.</Text>
      <TextField
        label="Respuesta (opcional)"
        placeholder="Se revisó y la tarjeta queda igual."
        value={response}
        onChangeText={dismissal.setResponse}
        editable={!busy}
        multiline
        maxLength={RESPONSE_MAX}
      />
      <Text style={typography.secondary}>{`${response.length} de ${RESPONSE_MAX} caracteres`}</Text>
      {message ? <Notice tone={message.tone} message={message.text} /> : null}
      <Button3D label={busy ? 'Descartando…' : 'Descartar reporte'} disabled={busy} onPress={() => void dismissal.confirm()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  effect: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, color: colors.textSecondaryOnDark },
  closed: { gap: 6, padding: 18, borderRadius: radius.card, borderWidth: 2, borderColor: colors.inputBorder, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.surfaceEdge },
  closedReason: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.amber },
  open: { gap: 10 },
  report: { gap: 6 },
  reason: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 19, color: colors.warningOnLight },
  quote: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.field,
    overflow: 'hidden',
    backgroundColor: '#EEF0F6',
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textOnLight,
  },
  front: { fontFamily: fonts.displaySemi, fontSize: 20, lineHeight: 25, color: colors.textOnLight },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  action: { flexGrow: 1 },
});
