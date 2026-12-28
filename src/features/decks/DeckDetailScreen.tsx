// Pantalla 18 · Detalle del mazo (RF-14, RF-28 a RF-31, CU-20 a CU-22), for the student and the teacher. Asignar
// (CU-08) is DeckAssignments and practicar, PracticeButton. Visual reference:
// design/pantallas_png/18_Detalle_del_mazo.png
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { IconButton3D } from '../../components/IconButton3D';
import { ChevronLeftIcon, ShieldCheckIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { CardImage, ZoneList } from '../cardImages/CardImage';
import { EmptyState } from '../teacher/parts';
import { plural } from '../teacher/texts';
import { lockedText } from './DeckCard';
import type { DeckContent, DeckStudy } from './deckDetail';
import type { DeckRole } from './deckList';
import { ExamDateCard } from './ExamDateCard';
import { PracticeButton, type PracticeUnit } from './PracticeButton';
import type { useDeckDetail } from './useDeckDetail';

const VISIBILITY: Record<DeckContent['visibility'], string> = {
  private: 'Privado: solo tú lo ves',
  section: 'Lo ven las personas de tus secciones de esta materia',
  institution: 'Lo ve toda la institución',
};

type Props = {
  role: DeckRole;
  deck: ReturnType<typeof useDeckDetail>;
  onBack: () => void;
  /** Opens the copy just made. */
  onOpenDeck: (deckId: number) => void;
  /** Opens Editar mazo (19); only the author has it. */
  onEdit: () => void;
  onDeleted: () => void;
  /** Evaluación diagnóstica (8) of a deck of the student they have not started. */
  diagnostic?: ReactNode;
  /** Opens the free practice of the deck or of one unit; only for the student. */
  onPractice?: (unit: PracticeUnit) => void;
  /** Sections of the teacher with this deck (CU-08); the student has none. */
  assignments?: ReactNode;
  /** Reportar error (20) under each card of someone else's deck; the author corrects it in Editar. */
  report?: (card: DeckContent['preview'][number], deck: DeckContent) => ReactNode;
};

export function DeckDetailScreen({ role, deck, onBack, onOpenDeck, onEdit, onDeleted, diagnostic, onPractice, assignments, report }: Props) {
  const { view } = deck;
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.column}>
          <View style={styles.back}>
            <IconButton3D accessibilityLabel="Volver" onPress={onBack}>
              <ChevronLeftIcon color={colors.textOnDark} />
            </IconButton3D>
          </View>
          {view.status === 'loading' ? <ActivityIndicator color={colors.amber} accessibilityLabel="Cargando" /> : null}
          {view.status === 'error' ? (
            <>
              <Notice tone="error" message={view.message} />
              <Button3D label="Reintentar" size="secondary" tone="dark" onPress={() => void deck.retry()} />
            </>
          ) : null}
          {view.status === 'gone' ? (
            <>
              <EmptyState title="Este mazo ya no está disponible" message={view.message} />
              <Button3D label="Volver a Mazos" size="secondary" tone="dark" onPress={onBack} />
            </>
          ) : null}
          {view.status === 'ready' ? (
            <>
              <Header content={view.content} />
              {view.warning ? <Notice message={view.warning} /> : null}
              {view.download === 'done' && isStudied(view.content, view.study) ? diagnostic : null}
              <Units units={view.content.units} study={view.study} />
              <Preview content={view.content} report={report} />
              {role === 'student' && view.download === 'done' && isStudied(view.content, view.study) ? (
                <ExamDateCard exam={view.study.exam} onSave={deck.setExamDate} />
              ) : null}
              {assignments}
              {view.content.isOwn ? <AuthorActions deck={deck} offline={view.warning !== null} onEdit={onEdit} onDeleted={onDeleted} /> : null}
              <Actions deck={deck} content={view.content} study={view.study} download={view.download} onOpenDeck={onOpenDeck} onPractice={onPractice} />
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const isStudied = ({ isOwn }: DeckContent, { isAdded, isAssigned }: DeckStudy) => isOwn || isAdded || isAssigned;

function Header({ content }: { content: DeckContent }) {
  const author = content.isOwn ? 'Hecho por ti' : content.authorName ? `Por ${content.authorName}` : null;
  const details = [...(author ? [author] : []), content.subjectName, plural(content.cardCount, 'tarjeta', 'tarjetas')];
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>
        {content.name}
      </Text>
      <Text style={styles.details}>{details.join(' · ')}</Text>
      {content.isOwn ? <Text style={styles.details}>{VISIBILITY[content.visibility]}</Text> : null}
      {content.isEndorsed ? (
        <View style={styles.endorsement}>
          <ShieldCheckIcon color={colors.mint} size={16} />
          <Text style={styles.endorsementText}>
            {content.endorsedBy ? `Avalado por Prof. ${content.endorsedBy}` : 'Avalado por el profesor'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Units({ units, study }: { units: DeckContent['units']; study: DeckStudy }) {
  if (units.length === 0) return <Text style={styles.details}>Este mazo aún no tiene tarjetas.</Text>;
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={typography.label}>
        Unidades
      </Text>
      {units.map((unit) => {
        const locked = study.lockedUnits.find((l) => l.unitId === unit.unitId);
        return (
          <View key={unit.unitId ?? 'none'} accessible style={styles.unit}>
            <View style={styles.unitText}>
              <Text style={typography.body}>{unit.unitId === null ? 'Sin unidad' : `${unit.number} · ${unit.name}`}</Text>
              {locked ? <Text style={typography.secondary}>{lockedText(locked)}</Text> : null}
            </View>
            <Text style={typography.secondary}>{plural(unit.cardCount, 'tarjeta', 'tarjetas')}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Preview({ content, report }: { content: DeckContent } & Pick<Props, 'report'>) {
  const cards = content.preview;
  if (cards.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={typography.label}>
        Vista previa
      </Text>
      {cards.map((card) => (
        <View key={card.cardId} style={styles.previewCard}>
          {/* A single element, except with an image: it may have a button to download it. */}
          <View accessible={!card.picture}>
            <Card3D contentStyle={styles.card}>
              <Text style={styles.front}>{card.front}</Text>
              {card.picture ? (
                <View style={styles.picture}>
                  <CardImage picture={card.picture} revealed />
                  <ZoneList zones={card.picture.zones} />
                </View>
              ) : (
                <Text style={styles.backText}>{card.back}</Text>
              )}
            </Card3D>
          </View>
          {content.isOwn ? null : report?.(card, content)}
        </View>
      ))}
    </View>
  );
}

type AuthorProps = Pick<Props, 'deck' | 'onEdit' | 'onDeleted'> & { offline: boolean };

function AuthorActions({ deck, offline, onEdit, onDeleted }: AuthorProps) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ask = (open: boolean) => {
    setProblem(null);
    setAsking(open);
  };
  const confirm = async () => {
    setProblem(null);
    const reason = await deck.deleteDeck();
    setProblem(reason);
    if (reason !== null) return;
    setAsking(false);
    onDeleted();
  };
  return (
    <View style={styles.section}>
      <View style={styles.pair}>
        <Button3D label="Editar" size="secondary" tone="dark" disabled={deck.busy} onPress={onEdit} style={styles.half} />
        <Button3D label="Eliminar" size="secondary" tone="dark" disabled={deck.busy} onPress={() => ask(true)} style={styles.half} />
      </View>
      {offline ? <Text style={typography.secondary}>Para editarlo o eliminarlo necesitas conexión a internet.</Text> : null}
      <Sheet visible={asking} title="¿Eliminar este mazo?" onClose={() => ask(false)}>
        <Text style={typography.body}>Dejará de aparecer en tus mazos y en los de quienes lo estudian. No se puede deshacer.</Text>
        {problem ? <Notice tone="error" message={problem} /> : null}
        <Button3D label="Conservar mazo" disabled={deck.busy} onPress={() => ask(false)} />
        <Button3D label={deck.busy ? 'Eliminando…' : 'Eliminar mazo'} size="secondary" tone="dark" disabled={deck.busy} onPress={() => void confirm()} />
      </Sheet>
    </View>
  );
}

type ActionsProps = Pick<Props, 'deck' | 'onOpenDeck' | 'onPractice'> & {
  content: DeckContent;
  study: DeckStudy;
  download: 'done' | 'running' | 'waiting';
};

function Actions({ deck, content, study, download, onOpenDeck, onPractice }: ActionsProps) {
  const { busy, message, copyId } = deck;
  // The person's own and assigned decks are already in their lists.
  const canSubscribe = !content.isOwn && !study.isAssigned;
  // The cards of a deck that is not studied are not on the phone.
  const canPractice = isStudied(content, study) && download === 'done' && content.cardCount > 0;
  return (
    <View style={styles.actions}>
      {study.isAdded && download !== 'done' ? (
        <Notice
          message={
            download === 'running'
              ? 'Agregado a tus mazos. Estamos descargando sus tarjetas…'
              : 'Agregado a tus mazos. Sus tarjetas se descargarán cuando haya conexión.'
          }
        />
      ) : null}
      {message ? <Notice tone={message.tone} message={message.text} /> : null}
      {copyId !== null ? (
        <>
          <Notice message="Creamos tu copia. Es privada: solo tú la ves." />
          <Button3D label="Abrir mi copia" size="secondary" tone="dark" onPress={() => onOpenDeck(copyId)} />
        </>
      ) : null}
      <View style={styles.pair}>
        {onPractice && canPractice ? (
          <PracticeButton units={content.units} lockedUnits={study.lockedUnits} onPractice={onPractice} style={styles.half} />
        ) : null}
        {copyId === null ? (
          <Button3D
            label="Copiar"
            size="secondary"
            tone="dark"
            disabled={busy}
            accessibilityHint="Crea un mazo tuyo y privado con estas tarjetas"
            onPress={() => void deck.copy()}
            style={styles.half}
          />
        ) : null}
      </View>
      {onPractice && canSubscribe && !study.isAdded ? (
        <Text style={typography.secondary}>Para practicarlo, agrégalo a tus mazos.</Text>
      ) : null}
      {canSubscribe && study.isAdded ? (
        <Button3D
          label="Quitar de mis mazos"
          size="secondary"
          tone="dark"
          disabled={busy}
          accessibilityHint="Tu progreso se conserva"
          onPress={() => void deck.remove()}
        />
      ) : null}
      {canSubscribe && !study.isAdded ? (
        <Button3D label="Agregar a mis mazos" disabled={busy} onPress={() => void deck.add()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, alignItems: 'center' },
  column: { flexGrow: 1, width: '100%', maxWidth: 560, gap: 18 },
  back: { flexDirection: 'row' },
  header: { gap: 6 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.textOnDark },
  details: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnDark },
  endorsement: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  endorsementText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.mint },
  section: { gap: 8 },
  unit: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.surface,
  },
  unitText: { flex: 1, gap: 2 },
  previewCard: { gap: 8 },
  card: { paddingVertical: 14, paddingHorizontal: 16, gap: 4 },
  front: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnLight },
  backText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: colors.textSecondaryOnLight },
  picture: { gap: 12, paddingTop: 8 },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  half: { flexGrow: 1 },
  actions: { marginTop: 'auto', gap: 12 },
});
