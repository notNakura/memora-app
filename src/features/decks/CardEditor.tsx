// Editor of one card of Nuevo mazo (19): question and answer, fill in the gap, put steps in order or covered image (RF-05). The mockup
// only has "Escribir tarjetas"; this full-screen sheet follows its fields and buttons.
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { FieldError } from '../../components/form/FieldError';
import { SelectField } from '../../components/form/SelectField';
import { TextField } from '../../components/form/TextField';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { TabSwitch } from '../../components/TabSwitch';
import { colors, spacing, typography } from '../../theme';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { type CardType, stepsOf } from '../review/cardContent';
import { type CardErrors, checkCard, type FormCard, type FormSubject, GAP, MAX_STEPS, newKey, optionsOf } from './deckForm';
import { ImageFields } from './ImageFields';

const TYPES: { key: CardType; label: string }[] = [
  { key: 'basic', label: 'Pregunta' },
  { key: 'cloze', label: 'Completar' },
  { key: 'ordering', label: 'Ordenar' },
  { key: 'image_occlusion', label: 'Imagen' },
];
const TEXTS: Record<CardType, { front: string; placeholder: string; hint: string }> = {
  basic: { front: 'Pregunta', placeholder: '¿Qué exige la tercera forma normal?', hint: 'Quien estudia lee la pregunta y recuerda la respuesta.' },
  cloze: { front: 'Frase', placeholder: `La clave ${GAP} identifica cada fila.`, hint: 'Quien estudia completa el espacio en blanco de la frase.' },
  ordering: { front: 'Pregunta', placeholder: '¿En qué orden se normaliza una tabla?', hint: 'Escribe los pasos en el orden correcto. Se muestran desordenados.' },
  image_occlusion: { front: 'Pregunta', placeholder: 'Nombra las partes de la célula', hint: 'Elige una foto y tapa lo que hay que recordar. Las zonas se destapan al ver la respuesta.' },
};
const MAX_WRONG = 3;
const NO_UNIT = 'none';

const trimmed = (lines: string[]) => lines.map((l) => l.trim()).filter(Boolean);

/** What is being written. The correct option is kept when it says the answer in other words. */
const fromCard = (card: FormCard | null) => {
  const correct = card?.options.find((o) => o.isCorrect)?.text ?? null;
  return {
    type: card?.type ?? 'basic',
    unitId: card?.unitId ?? null,
    front: card?.front ?? '',
    answer: card?.type === 'basic' || card?.type === 'cloze' ? card.back : '',
    steps: card?.type === 'ordering' ? stepsOf(card.back) : ['', ''],
    wrong: card?.options.filter((o) => !o.isCorrect).map((o) => o.text) ?? [],
    correct: correct !== null && correct.toLowerCase() !== card?.back.toLowerCase() ? correct : null,
    photo: card?.photo,
    imageId: card?.imageId,
    zones: card?.zones ?? [],
  };
};
type Draft = ReturnType<typeof fromCard>;

function toCard(draft: Draft, { key, cardId }: Pick<FormCard, 'key' | 'cardId'>): FormCard {
  const { type, unitId, front, answer, steps, wrong, correct, photo, imageId, zones } = draft;
  if (type === 'image_occlusion') {
    const written = zones.map((zone) => ({ ...zone, text: zone.text.trim() }));
    return { key, cardId, type, unitId, front: front.trim(), back: '', options: [], photo, imageId, zones: written };
  }
  const back = type === 'ordering' ? trimmed(steps).join(' | ') : answer.trim();
  const others = type === 'ordering' ? [] : trimmed(wrong);
  return { key, cardId, type, unitId, front: front.trim(), back, options: optionsOf(correct ?? back, others) };
}

type Props = {
  /** Null to write a new one. */
  card: FormCard | null;
  /** Its place in the deck, from 1. */
  number: number;
  units: FormSubject['units'];
  /** What the server said about it. */
  error?: string;
  /** Where it leaves what is written and not saved yet, in case the phone closes the app. */
  writing: RefObject<FormCard | null>;
  onSave: (card: FormCard) => void;
  onRemove: (key: string) => void;
  /** Before the phone shows its camera or its gallery. */
  onPickPhoto: () => Promise<void>;
  onClose: () => void;
};

export function CardEditor({ card, number, units, error, writing, onSave, onRemove, onPickPhoto, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const [draft, setDraft] = useState(() => fromCard(card));
  const [start, setStart] = useState(draft);
  const [errors, setErrors] = useState<CardErrors>({});
  const [asking, setAsking] = useState<'close' | 'remove' | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const cursor = useRef<number | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const [dragging, setDragging] = useState(false);
  const { type } = draft;

  useEffect(() => {
    const unsaved = draft === start ? null : toCard(draft, card ?? { key: newKey() });
    writing.current = unsaved && (unsaved.front || unsaved.back || unsaved.options.length > 0 || unsaved.photo) ? unsaved : null;
    return () => {
      writing.current = null;
    };
  }, [card, draft, start, writing]);

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors({});
    setJustSaved(false);
  };
  const close = () => (draft === start ? onClose() : setAsking('close'));
  const save = (another: boolean) => {
    const next = toCard(draft, card ?? { key: newKey() });
    const found: CardErrors = checkCard(next);
    if (type === 'ordering' && draft.steps.some((s) => s.includes('|'))) found.back = 'Un paso no puede llevar el signo |.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSave(next);
    if (!another) return onClose();
    // The next card is usually of the same kind and unit.
    const empty = { ...fromCard(null), type, unitId: draft.unitId };
    setDraft(empty);
    setStart(empty);
    setJustSaved(true);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const addGap = () => {
    const at = cursor.current ?? draft.front.length;
    change({ front: draft.front.slice(0, at) + GAP + draft.front.slice(at) });
  };

  return (
    <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets scrollEnabled={!dragging}>
            <View style={styles.column}>
              <ScreenHeader title={`Tarjeta ${number}`} onBack={close} />
              {error ? <Notice tone="error" message={error} /> : null}
              {justSaved ? <Notice message="Tarjeta guardada. Escribe la siguiente." /> : null}
              <TabSwitch accessibilityLabel="Tipo de tarjeta" tabs={TYPES} value={type} onChange={(next) => change({ type: next })} />
              <Text style={typography.secondary}>{TEXTS[type].hint}</Text>
              {units.length > 0 ? (
                <View style={styles.unit}>
                  <SelectField
                    label="Unidad"
                    value={draft.unitId === null ? NO_UNIT : String(draft.unitId)}
                    options={[
                      { value: NO_UNIT, label: 'Sin unidad' },
                      ...units.map((u) => ({ value: String(u.unitId), label: `${u.number} · ${u.name}` })),
                    ]}
                    onChange={(value) => change({ unitId: value === NO_UNIT ? null : Number(value) })}
                  />
                </View>
              ) : null}
              <TextField
                label={TEXTS[type].front}
                placeholder={TEXTS[type].placeholder}
                value={draft.front}
                onChangeText={(front) => change({ front })}
                onSelectionChange={(e) => (cursor.current = e.nativeEvent.selection.start)}
                error={errors.front}
                multiline
              />
              {type === 'cloze' ? (
                <Button3D
                  label="Poner espacio en blanco"
                  size="secondary"
                  tone="dark"
                  accessibilityHint={`Escribe ${GAP.length} guiones bajos donde está el cursor`}
                  onPress={addGap}
                />
              ) : null}
              {type === 'image_occlusion' ? (
                // With a key: the next card starts again.
                <ImageFields key={number} draft={draft} errors={errors} onChange={change} onPick={onPickPhoto} onDragging={setDragging} />
              ) : type === 'ordering' ? (
                <Lines name="Paso" addLabel="Agregar paso" values={draft.steps} min={2} max={MAX_STEPS} error={errors.back} onChange={(steps) => change({ steps })} />
              ) : (
                <>
                  <TextField
                    label={type === 'cloze' ? 'Lo que va en el espacio' : 'Respuesta'}
                    value={draft.answer}
                    onChangeText={(answer) => change({ answer })}
                    error={errors.back}
                    multiline
                  />
                  <Text accessibilityRole="header" style={typography.heading}>
                    Opciones incorrectas
                  </Text>
                  <Text style={typography.secondary}>
                    Son opcionales: se usan en las preguntas de selección. Si faltan, se toman respuestas de otras tarjetas del mazo.
                  </Text>
                  {draft.correct !== null && draft.wrong.length > 0 ? (
                    <TextField label="Opción correcta" value={draft.correct} onChangeText={(correct) => change({ correct })} />
                  ) : null}
                  <Lines
                    name="Opción incorrecta"
                    addLabel="Agregar opción incorrecta"
                    values={draft.wrong}
                    min={0}
                    max={MAX_WRONG}
                    error={errors.options}
                    onChange={(wrong) => change({ wrong })}
                  />
                </>
              )}
              <View style={styles.actions}>
                {asking ? (
                  <>
                    <Notice tone="error" message={asking === 'close' ? 'No has guardado esta tarjeta.' : '¿Quitar esta tarjeta del mazo?'} />
                    <Button3D label="Seguir escribiendo" onPress={() => setAsking(null)} />
                    <Button3D
                      label={asking === 'close' ? 'Salir sin guardarla' : 'Quitar tarjeta'}
                      size="secondary"
                      tone="dark"
                      onPress={() => {
                        if (asking === 'remove' && card) onRemove(card.key);
                        onClose();
                      }}
                    />
                  </>
                ) : (
                  <>
                    {card ? (
                      <Button3D label="Quitar tarjeta" size="secondary" tone="dark" onPress={() => setAsking('remove')} />
                    ) : (
                      <Button3D label="Guardar y escribir otra" size="secondary" tone="dark" onPress={() => save(true)} />
                    )}
                    <Button3D label="Guardar tarjeta" onPress={() => save(false)} />
                  </>
                )}
              </View>
            </View>
          </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

type LinesProps = {
  name: string;
  addLabel: string;
  values: string[];
  min: number;
  max: number;
  error?: string;
  onChange: (values: string[]) => void;
};

/** Numbered text fields that can be added and removed. */
function Lines({ name, addLabel, values, min, max, error, onChange }: LinesProps) {
  return (
    <View style={styles.lines}>
      {values.map((value, i) => (
        <View key={i} style={styles.line}>
          <View style={styles.grow}>
            <TextField label={`${name} ${i + 1}`} value={value} onChangeText={(text) => onChange(values.map((v, j) => (j === i ? text : v)))} />
          </View>
          {values.length > min ? (
            <IconButton3D accessibilityLabel={`Quitar ${name.toLowerCase()} ${i + 1}`} onPress={() => onChange(values.filter((_, j) => j !== i))}>
              <CloseIcon color={colors.textOnDark} />
            </IconButton3D>
          ) : null}
        </View>
      ))}
      <FieldError message={error} />
      {values.length < max ? <Button3D label={addLabel} size="secondary" tone="dark" onPress={() => onChange([...values, ''])} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  content: { flexGrow: 1, paddingTop: 20, paddingHorizontal: spacing.screenX, paddingBottom: 28, alignItems: 'center' },
  column: { flexGrow: 1, width: '100%', maxWidth: 560, gap: 16 },
  // The field fills its row, not the empty height of the screen.
  unit: { flexDirection: 'row' },
  lines: { gap: 12 },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  grow: { flex: 1 },
  actions: { marginTop: 'auto', paddingTop: 8, gap: 12 },
});
