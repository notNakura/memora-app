// What the administrator reads before deciding in Moderación (37): the reports of a card, its answer, and the whole deck,
// read-only. Nobody is told who reported.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card3D } from '../../components/Card3D';
import type { InappropriateReport, ModeratedCard, ReportedCard, ReportedDeck } from '../../services/api/admin';
import { colors, fonts, radius } from '../../theme';
import { Sheet } from '../academic/parts';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { type CardPicture, pictureOf } from '../cardImages/zones';
import { answerText } from '../reports/reportCard';
import { spokenFront } from '../review/cardContent';
import { CardToRead } from '../teacher/CardToRead';
import { LoadGate, useLoad } from '../teacher/parts';
import { daysAgoText, plural, shortDate } from '../teacher/texts';
import { adminStyles, PillButton } from './AdminFrame';
import type { AdminService } from './adminService';

/** A deck with what was reported of it. `deck` is null when only some hidden card of it is left. */
export type DeckGroup = { deckId: number; name: string; deck: ReportedDeck | null; cards: ReportedCard[] };

/** In the order of the server: the decks to decide first. */
export function groupByDeck(decks: ReportedDeck[], cards: ReportedCard[]): DeckGroup[] {
  const groups = new Map<number, DeckGroup>(decks.map((deck) => [deck.deckId, { deckId: deck.deckId, name: deck.name, deck, cards: [] }]));
  for (const card of cards) {
    const group = groups.get(card.deckId) ?? { deckId: card.deckId, name: card.deckName, deck: null, cards: [] };
    group.cards.push(card);
    groups.set(card.deckId, group);
  }
  return [...groups.values()];
}

/** All the cards of a deck, page by page. */
export async function readDeck(service: Pick<AdminService, 'moderatedDeck'>, deckId: number): Promise<ModeratedCard[]> {
  const cards: ModeratedCard[] = [];
  let after: number | null = null;
  do {
    const page: Awaited<ReturnType<typeof service.moderatedDeck>> = await service.moderatedDeck(deckId, after);
    cards.push(...page.cards);
    after = page.nextAfter;
  } while (after !== null);
  return cards;
}

export const times = (n: number) => (n === 1 ? '1 vez' : `${n} veces`);

function Reports({ reports }: { reports: InappropriateReport[] }) {
  return reports.map(({ description, reportedAt, daysAgo }, i) => (
    <View key={i} style={styles.report}>
      <Text style={adminStyles.muted}>{`Reporte del ${shortDate(reportedAt)} · ${daysAgoText(daysAgo).toLowerCase()}`}</Text>
      <Text style={styles.comment}>{description ? `«${description}»` : 'Sin comentario.'}</Text>
    </View>
  ));
}

type CardProps = {
  card: ReportedCard;
  disabled: boolean;
  onAct: (action: 'hide' | 'restore' | 'keep') => void;
};

/** A reported card with its answer, what was said about it and the decision. */
export function ReportedCardView({ card, disabled, onAct }: CardProps) {
  const picture = pictureOf(card);
  const button = (label: string, action: Parameters<CardProps['onAct']>[0]) => (
    <PillButton label={label} accessibilityLabel={`${label}: ${spokenFront(card.front)}`} disabled={disabled} onPress={() => onAct(action)} />
  );
  return (
    <View style={styles.card}>
      <Text style={adminStyles.muted}>
        {card.isHidden ? 'Tarjeta oculta por moderación' : `Tarjeta reportada ${times(card.reportCount)} · contenido inapropiado`}
      </Text>
      <Text accessibilityLabel={spokenFront(card.front)} style={adminStyles.strong}>
        {card.front}
      </Text>
      {/* The answer of an image card is in its zones. */}
      {card.back && !picture ? <Text style={styles.back}>{`Reverso: ${answerText(card.type ?? 'basic', card.back)}`}</Text> : null}
      <ReportedImage picture={picture} front={card.front} />
      <Reports reports={card.reports ?? []} />
      <View style={adminStyles.actions}>
        {card.isHidden ? (
          button('Restaurar tarjeta', 'restore')
        ) : (
          <>
            {card.reports ? button('Mantener tarjeta', 'keep') : null}
            {button('Ocultar tarjeta', 'hide')}
          </>
        )}
      </View>
    </View>
  );
}

/** Shown only when asked: it uses mobile data, and it may be inappropriate. */
function ReportedImage({ picture, front, onLight }: { picture: CardPicture | null; front: string; onLight?: boolean }) {
  const [isShown, setShown] = useState(false);
  if (!picture) return null;
  const label = isShown ? 'Ocultar la imagen' : 'Ver la imagen';
  const image = (
    <>
      <CardImage picture={picture} revealed />
      <ZoneList zones={picture.zones} />
    </>
  );
  return (
    <>
      <View style={adminStyles.actions}>
        <PillButton label={label} accessibilityLabel={`${label} de ${front}`} onLight={onLight} onPress={() => setShown((shown) => !shown)} />
      </View>
      {!isShown ? null : onLight ? (
        image
      ) : (
        <Card3D tone="white" contentStyle={styles.picture}>
          {image}
        </Card3D>
      )}
    </>
  );
}

const PAGE = 30;

/** The deck as its students read it, with what was reported next to each card. Nothing can be changed here. */
export function DeckSheet({ group, service, onClose }: { group: DeckGroup; service: Pick<AdminService, 'moderatedDeck'>; onClose: () => void }) {
  const cards = useLoad(() => readDeck(service, group.deckId));
  const [shown, setShown] = useState(PAGE);
  return (
    <Sheet visible title={group.name} accessibilityLabel={`Mazo ${group.name}`} onClose={onClose}>
      <Text style={adminStyles.muted}>
        {`${group.deck ? `Autor: ${group.deck.authorName}. ` : ''}Solo lectura: se decide en la pantalla anterior.`}
      </Text>
      <LoadGate state={cards.state} onRetry={cards.reload}>
        {(all) => (
          <>
            {all.length === 0 ? <Text style={adminStyles.muted}>Este mazo no tiene tarjetas.</Text> : null}
            {all.slice(0, shown).map((card, i) => (
              <View key={card.cardId} style={styles.read}>
                <CardToRead
                  card={card}
                  position={i + 1}
                  total={all.length}
                  picture={<ReportedImage picture={pictureOf(card)} front={card.front} onLight />}
                />
                {card.isHidden ? <Text style={adminStyles.strong}>Oculta por moderación: los estudiantes no la ven.</Text> : null}
                <Reports reports={card.reports} />
              </View>
            ))}
            {all.length > shown ? (
              <>
                <Text style={adminStyles.muted}>{`Ves ${shown} de ${plural(all.length, 'tarjeta', 'tarjetas')}.`}</Text>
                <PillButton label="Ver más tarjetas" onPress={() => setShown((n) => n + PAGE)} />
              </>
            ) : null}
          </>
        )}
      </LoadGate>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    padding: 14,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  back: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.textOnDark },
  report: { gap: 2, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.inputBorder },
  comment: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.textOnDark },
  picture: { gap: 12, padding: 16 },
  read: { gap: 8 },
});
