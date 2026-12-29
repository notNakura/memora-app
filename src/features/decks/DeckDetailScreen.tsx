// Pantalla 18 · Detalle del mazo (RF-14, RF-28 a RF-31, CU-20 a CU-22), for the student and the teacher. Asignar
// (CU-08) is DeckAssignments, practicar is PracticeButton and the cards, DeckPreview. Visual reference:
// design/pantallas_png/18_Detalle_del_mazo.png
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { IconButton3D } from '../../components/IconButton3D';
import { ChevronLeftIcon, ShieldCheckIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { EmptyState } from '../teacher/parts';
import { plural } from '../teacher/texts';
import { lockedText } from './DeckCard';
import { type DeckContent, type DeckStudy, isPersonal } from './deckDetail';
import type { DeckRole } from './deckList';
import { DeckPreview } from './DeckPreview';
import { ExamDateCard } from './ExamDateCard';
import { PERSONAL_TEXTS, personalVisibility } from './personalDeck';
import { PracticeButton, type PracticeUnit } from './PracticeButton';
import { copyName, type DeckView, type useDeckDetail } from './useDeckDetail';

type Download = Extract<DeckView, { status: 'ready' }>['download'];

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
  /** The diagnostic is pending, or it is not known yet: the preview keeps the answers, which would spoil it. */
  diagnosticPending?: boolean;
  /** Opens the free practice of the deck or of one unit; only for the student. */
  onPractice?: (unit: PracticeUnit) => void;
  /** Sections of the teacher with this deck (CU-08); the student has none. */
  assignments?: ReactNode;
  /** Reportar error (20) with the answer of a card of someone else's deck; the author corrects it in Editar. */
  report?: (card: DeckContent['preview'][number], deck: DeckContent) => ReactNode;
};

export function DeckDetailScreen({ role, deck, onBack, onOpenDeck, onEdit, onDeleted, diagnostic, diagnosticPending = false, onPractice, assignments, report }: Props) {
  const { view } = deck;
  /** A diagnostic arrives with the cards. */
  const lockedAnswers = ({ content, study, download }: Extract<DeckView, { status: 'ready' }>) => {
    if (role !== 'student' || !isStudied(content, study)) return null;
    if (download !== 'done') return 'Podrás ver las respuestas cuando se descargue el mazo.';
    return diagnosticPending ? 'Podrás ver las respuestas cuando respondas la diagnóstica.' : null;
  };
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
              <Header content={view.content} role={role} />
              {view.warning ? <Notice message={view.warning} /> : null}
              <StudyAction deck={deck} content={view.content} study={view.study} download={view.download} onPractice={onPractice} />
              {view.download === 'done' && isStudied(view.content, view.study) ? diagnostic : null}
              {/* It has no units: the header says how many cards there are. */}
              {isPersonal(view.content) && view.content.cardCount > 0 ? null : <Units units={view.content.units} study={view.study} />}
              <DeckPreview
                cards={view.content.preview}
                locked={lockedAnswers(view)}
                report={view.content.isOwn ? undefined : (card) => report?.(card, view.content)}
              />
              {role === 'student' && view.download === 'done' && isStudied(view.content, view.study) ? (
                <ExamDateCard exam={view.study.exam} onSave={deck.setExamDate} />
              ) : null}
              {assignments}
              {view.content.isOwn ? <AuthorActions deck={deck} content={view.content} offline={view.warning !== null} onEdit={onEdit} onDeleted={onDeleted} /> : null}
              {isPersonal(view.content) ? null : <Actions deck={deck} content={view.content} study={view.study} onOpenDeck={onOpenDeck} />}
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const isStudied = ({ isOwn }: DeckContent, { isAdded, isAssigned }: DeckStudy) => isOwn || isAdded || isAssigned;

function Header({ content, role }: { content: DeckContent; role: DeckRole }) {
  const author = content.isOwn ? 'Hecho por ti' : content.authorName ? `Por ${content.authorName}` : null;
  const details = [...(author ? [author] : []), content.subjectName ?? PERSONAL_TEXTS.name, plural(content.cardCount, 'tarjeta', 'tarjetas')];
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>
        {content.name}
      </Text>
      <Text style={styles.details}>{details.join(' · ')}</Text>
      {content.isOwn ? <Text style={styles.details}>{isPersonal(content) ? personalVisibility(role) : VISIBILITY[content.visibility]}</Text> : null}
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

type AuthorProps = Pick<Props, 'deck' | 'onEdit' | 'onDeleted'> & { content: DeckContent; offline: boolean };

function AuthorActions({ deck, content, offline, onEdit, onDeleted }: AuthorProps) {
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
        <Text style={typography.body}>
          {`Dejará de aparecer en tus mazos${isPersonal(content) ? '' : ' y en los de quienes lo estudian'}. No se puede deshacer.`}
        </Text>
        {problem ? <Notice tone="error" message={problem} /> : null}
        <Button3D label="Conservar mazo" disabled={deck.busy} onPress={() => ask(false)} />
        <Button3D label={deck.busy ? 'Eliminando…' : 'Eliminar mazo'} size="secondary" tone="dark" disabled={deck.busy} onPress={() => void confirm()} />
      </Sheet>
    </View>
  );
}

type StudyProps = Pick<Props, 'deck' | 'onPractice'> & { content: DeckContent; study: DeckStudy; download: Download };

/** Agregar a mis mazos, and Practicar ahora once its cards are on the phone: they share the place, in view without scrolling. */
function StudyAction({ deck, content, study, download, onPractice }: StudyProps) {
  const { busy, message } = deck;
  const problem = message?.about === 'add' ? <Notice tone={message.tone} message={message.text} /> : null;
  if (!isStudied(content, study)) {
    return (
      <View style={styles.section}>
        {problem}
        <Button3D label="Agregar a mis mazos" disabled={busy} onPress={() => void deck.add()} />
        {onPractice ? <Text style={typography.secondary}>Para practicarlo, agrégalo a tus mazos.</Text> : null}
      </View>
    );
  }
  return (
    <>
      {problem}
      {study.isAdded && download !== 'done' ? (
        <Notice
          message={
            download === 'running'
              ? 'Agregado a tus mazos. Estamos descargando sus tarjetas…'
              : 'Agregado a tus mazos. Sus tarjetas se descargarán cuando haya conexión.'
          }
        />
      ) : null}
      {/* The cards of a deck that is not studied are not on the phone. */}
      {onPractice && download === 'done' && content.cardCount > 0 ? (
        <PracticeButton units={content.units} lockedUnits={study.lockedUnits} onPractice={onPractice} />
      ) : null}
    </>
  );
}

type ActionsProps = Pick<Props, 'deck' | 'onOpenDeck'> & { content: DeckContent; study: DeckStudy };

function Actions({ deck, content, study, onOpenDeck }: ActionsProps) {
  const { busy, message, copyId } = deck;
  const [asking, setAsking] = useState(false);
  const copy = async () => {
    if (await deck.copy(content.name)) setAsking(false);
  };
  return (
    <View style={styles.actions}>
      {message?.about === 'deck' || (message?.about === 'copy' && !asking) ? <Notice tone={message.tone} message={message.text} /> : null}
      {copyId !== null ? (
        <>
          <Notice message={`Creamos «${copyName(content.name)}». Es privada: solo tú la ves.`} />
          <Button3D label="Abrir mi copia" size="secondary" tone="dark" onPress={() => onOpenDeck(copyId)} />
        </>
      ) : (
        <Button3D label="Copiar" size="secondary" tone="dark" disabled={busy} onPress={() => setAsking(true)} />
      )}
      {/* The person's own and assigned decks are always in their lists. */}
      {study.isAdded && !content.isOwn && !study.isAssigned ? (
        <Button3D
          label="Quitar de mis mazos"
          size="secondary"
          tone="dark"
          disabled={busy}
          accessibilityHint="Tu progreso se conserva"
          onPress={() => void deck.remove()}
        />
      ) : null}
      <Sheet visible={asking} title="¿Copiar este mazo?" onClose={() => setAsking(false)}>
        <Text style={typography.body}>
          {`Sirve para cambiar sus tarjetas a tu manera sin tocar el original. Se llamará «${copyName(content.name)}» y solo tú la verás.`}
        </Text>
        <Text style={typography.body}>
          Las tarjetas de la copia se repasan aparte: empiezan desde cero y, si estudias los dos mazos, te saldrán dos veces.
        </Text>
        {message?.about === 'copy' ? <Notice tone={message.tone} message={message.text} /> : null}
        <Button3D label={busy ? 'Copiando…' : 'Crear copia'} disabled={busy} onPress={() => void copy()} />
        <Button3D label="Cancelar" size="secondary" tone="dark" onPress={() => setAsking(false)} />
      </Sheet>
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
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  half: { flexGrow: 1 },
  actions: { marginTop: 'auto', gap: 12 },
});
