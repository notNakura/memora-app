// Pantalla 19 · Nuevo mazo and Editar mazo (RF-05, RF-07, RF-31, CU-05, CU-06, CU-22), for the student and the teacher.
// Visual reference: design/pantallas_png/19_Subir_mazo.png
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { FieldError } from '../../components/form/FieldError';
import { SelectField } from '../../components/form/SelectField';
import { TextField } from '../../components/form/TextField';
import { ImportIcon, PencilIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { colors, fonts, radius, spacing, typography } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { type CardType, spokenFront } from '../review/cardContent';
import { plural } from '../teacher/texts';
import { CardEditor } from './CardEditor';
import { type DeckForm, type FormCard, type FormSubject, MAX_CARDS } from './deckForm';
import type { DeckRole } from './deckList';
import { ImportCards } from './ImportCards';
import { PERSONAL_TEXTS, personalVisibility } from './personalDeck';
import type { useDeckForm } from './useDeckForm';

const TYPE_NAMES: Record<CardType, string> = {
  basic: 'Pregunta y respuesta',
  cloze: 'Completar',
  ordering: 'Ordenar pasos',
  image_occlusion: 'Imagen con zonas tapadas',
};

const VISIBILITIES: { value: DeckForm['visibility']; title: string }[] = [
  { value: 'private', title: 'Solo yo' },
  { value: 'section', title: 'Mi sección' },
  { value: 'institution', title: 'Toda la institución' },
];

/** Value of a personal deck in Materia. */
const NO_SUBJECT = 'none';

function consequence(value: DeckForm['visibility'], role: DeckRole, subject: FormSubject | undefined) {
  if (value === 'private') return 'Privado';
  if (value === 'institution') return 'Aparece en Mazos';
  const sections = subject?.sections.join(', ') || 'Las personas de tus secciones de la materia';
  return role === 'student' ? `${sections} · el profesor puede avalarlo` : sections;
}

type Props = {
  role: DeckRole;
  /** The subject of a published deck does not change. */
  mode: 'new' | 'edit';
  subjects: FormSubject[];
  deck: ReturnType<typeof useDeckForm>;
  /** cardId of a card to correct at once. */
  openCard?: number;
  onBack: () => void;
  onSubmit: () => void;
  /** The card editor closed, and the form already has the card if it was saved. */
  onCardClosed: () => void;
  /** Before the phone shows its files, its camera or its gallery. */
  onPickFile: () => Promise<void>;
};

const TITLES = { new: 'Nuevo mazo', edit: 'Editar mazo' };

/** A deck only for the person is not published. */
function submitText({ mode, busy }: { mode: Props['mode']; busy: boolean }, visibility: DeckForm['visibility']) {
  if (mode === 'new' && visibility !== 'private') return busy ? 'Publicando…' : 'Publicar';
  if (busy) return 'Guardando…';
  return mode === 'new' ? 'Guardar mazo' : 'Guardar cambios';
}

export function DeckFormScreen({ role, mode, subjects, deck, openCard, onBack, onSubmit, onCardClosed, onPickFile }: Props) {
  const { form, errors, cardErrors, message, busy } = deck;
  const [editing, setEditing] = useState<{ card: FormCard | null } | null>(() => {
    const card = form.cards.find((c) => c.cardId !== undefined && c.cardId === openCard);
    return card ? { card } : null;
  });
  const [importing, setImporting] = useState(false);
  const subject = subjects.find((s) => s.subjectId === form.subjectId);
  const full = form.cards.length >= MAX_CARDS;
  const wrong = form.cards.findIndex((c) => cardErrors[c.key]);

  const isEditing = editing !== null;
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !isEditing) onCardClosed();
    wasEditing.current = isEditing;
  }, [isEditing, onCardClosed]);

  /** Not while it is being saved: see useDeckForm. */
  const open = useCallback((card: FormCard | null) => (busy ? undefined : setEditing({ card })), [busy]);
  const renderCard = useCallback(
    ({ item, index }: { item: FormCard; index: number }) => <CardRow card={item} number={index + 1} error={cardErrors[item.key]} disabled={busy} onOpen={open} />,
    [busy, cardErrors, open],
  );

  return (
    <SafeAreaView style={styles.safe}>
      {/* A list, not a ScrollView: a deck can have 500 cards and only the ones in view are drawn. */}
      <FlatList
        data={form.cards}
        keyExtractor={(card) => card.key}
        renderItem={renderCard}
        style={styles.list}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title={TITLES[mode]} onBack={onBack} />
            <TextField
              label="Nombre del mazo"
              value={form.name}
              onChangeText={(name) => deck.change({ name }, 'name')}
              maxLength={100}
              editable={!busy}
              error={errors.name}
            />
            {mode === 'new' && (subjects.length > 0 || !form.isPersonal) ? (
              <SelectField
                label="Materia"
                value={form.isPersonal ? NO_SUBJECT : form.subjectId === null ? null : String(form.subjectId)}
                options={[
                  ...subjects.map((s) => ({ value: String(s.subjectId), label: s.name })),
                  // A teacher makes decks for a section; they only have the personal ones they made as a student.
                  ...(role === 'student' || form.isPersonal ? [{ value: NO_SUBJECT, label: PERSONAL_TEXTS.option }] : []),
                ]}
                onChange={(value) => deck.setSubject(value === NO_SUBJECT ? null : Number(value))}
                error={errors.subjectId}
                disabled={busy}
              />
            ) : (
              <Text style={typography.secondary}>
                {!form.isPersonal
                  ? `${subject?.name}. Quienes estudian este mazo conservan su progreso.`
                  : mode === 'new'
                    ? PERSONAL_TEXTS.withoutSection
                    : PERSONAL_TEXTS.editing}
              </Text>
            )}
            {full ? (
              <Notice message={`Un mazo puede tener hasta ${MAX_CARDS} tarjetas.`} />
            ) : (
              <View style={styles.ways}>
                <Card3D accessibilityLabel="Escribir tarjetas" style={styles.way} contentStyle={styles.write} disabled={busy} onPress={() => open(null)}>
                  <PencilIcon color={colors.textOnLight} />
                  <Text style={styles.writeText}>Escribir tarjetas</Text>
                </Card3D>
                <Card3D tone="dark" accessibilityLabel="Importar archivo" style={styles.way} contentStyle={styles.write} disabled={busy} onPress={() => setImporting(true)}>
                  <ImportIcon color={colors.textOnDark} />
                  <Text style={[styles.writeText, styles.importText]}>Importar archivo</Text>
                </Card3D>
              </View>
            )}
            <FieldError message={errors.cards} />
            {form.isPersonal ? (
              <View style={styles.options}>
                <Text accessibilityRole="header" style={styles.heading}>
                  ¿Quién puede verlo?
                </Text>
                <Notice message={personalVisibility(role)} />
              </View>
            ) : (
              <View accessibilityRole="radiogroup" accessibilityLabel="¿Quién puede verlo?" style={styles.options}>
                <Text accessibilityRole="header" style={styles.heading}>
                  ¿Quién puede verlo?
                </Text>
                {VISIBILITIES.map(({ value, title }) => (
                  <OptionRow
                    key={value}
                    title={title}
                    description={consequence(value, role, subject)}
                    selected={form.visibility === value}
                    disabled={busy}
                    onPress={() => deck.change({ visibility: value })}
                  />
                ))}
              </View>
            )}
            {form.cards.length > 0 ? (
              <Text accessibilityRole="header" style={styles.heading}>
                {plural(form.cards.length, 'tarjeta', 'tarjetas')}
              </Text>
            ) : null}
          </View>
        }
      />
      <View style={styles.footer}>
        {message ? <Notice tone={message.tone} message={message.text} /> : null}
        {wrong >= 0 ? (
          <Button3D label={`Corregir la tarjeta ${wrong + 1}`} size="secondary" tone="dark" disabled={busy} onPress={() => open(form.cards[wrong])} />
        ) : null}
        <Button3D label={submitText({ mode, busy }, form.visibility)} disabled={busy} onPress={onSubmit} />
      </View>
      {editing ? (
        <CardEditor
          card={editing.card}
          number={(editing.card ? form.cards.indexOf(editing.card) : form.cards.length) + 1}
          units={subject?.units ?? []}
          error={editing.card ? cardErrors[editing.card.key] : undefined}
          writing={deck.writing}
          onSave={deck.saveCard}
          onRemove={deck.removeCard}
          onPickPhoto={onPickFile}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {importing ? (
        <ImportCards
          units={form.isPersonal ? 'none' : (subject?.units ?? null)}
          countThatFit={deck.countThatFit}
          onPickFile={onPickFile}
          onAdd={deck.addCards}
          onClose={() => setImporting(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

type RowProps = { card: FormCard; number: number; error?: string; disabled: boolean; onOpen: (card: FormCard) => void };

const CardRow = memo(function CardRow({ card, number, error, disabled, onOpen }: RowProps) {
  const type = TYPE_NAMES[card.type];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`Tarjeta ${number}`, type, spokenFront(card.front), ...(error ? [error] : [])].join('. ')}
      accessibilityHint="Abre la tarjeta para corregirla o quitarla"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={tapFeedback}
      onPress={() => onOpen(card)}
      style={({ pressed }) => [styles.row, error ? styles.rowError : null, pressed && styles.rowPressed, disabled && styles.disabled]}
    >
      <Text style={typography.label}>{number}</Text>
      <View style={styles.rowText}>
        <Text numberOfLines={2} style={typography.body}>
          {card.front}
        </Text>
        <Text style={typography.secondary}>{type}</Text>
        <FieldError message={error} />
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  list: { flex: 1 },
  content: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 20, gap: 10 },
  header: { gap: 20 },
  write: { minHeight: 92, padding: 12, alignItems: 'center', justifyContent: 'center', gap: 8 },
  // One under the other when the letter is large.
  ways: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  way: { flexGrow: 1, flexBasis: 150 },
  writeText: { fontFamily: fonts.displaySemi, fontSize: 15, color: colors.textOnLight, textAlign: 'center' },
  importText: { color: colors.textOnDark },
  options: { gap: 10 },
  heading: { ...typography.heading, fontSize: 22 },
  footer: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingTop: 12, paddingHorizontal: spacing.screenX, paddingBottom: 16, gap: 12 },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.surface,
  },
  rowError: { borderColor: colors.amber },
  rowPressed: { backgroundColor: colors.surfaceEdge },
  disabled: { opacity: 0.5 },
  rowText: { flex: 1, gap: 2 },
});
