// One question of Revisar preguntas (31): to read, being rewritten, or in its place while the order changes.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { tapFeedback } from '../../components/feedback';
import { FieldError } from '../../components/form/FieldError';
import { TextField } from '../../components/form/TextField';
import { CloseIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { TextLink } from '../../components/TextLink';
import type { Question } from '../../services/api/teacherAssessments';
import { colors, fonts, radius, sizes, typography } from '../../theme';
import { spokenFront } from '../review/cardContent';
import { teacherStyles as t } from '../teacher/parts';
import type { Review } from './useReview';

const MAX_PROMPT = 2000;

export const NOT_SAVED =
  'No se guardó: cuando la evaluación abre, sus preguntas ya no se pueden cambiar. Si necesitas este texto, cópialo antes de cerrar la edición.';

type Props = { question: Question; index: number; total: number; canEdit: boolean; review: Review; onRemove: () => void };

/** What a student chooses from. The correct one is marked only here. */
function Options({ options, number }: { options: Question['options']; number: number }) {
  if (options.length === 0) return null;
  const spoken = options.map((o) => `${spokenFront(o.text)}${o.isCorrect ? ', la correcta' : ''}`).join('; ');
  return (
    <View accessible accessibilityLabel={`Opciones de la pregunta ${number}: ${spoken}`} style={styles.options}>
      {options.map((o) => (
        <View key={o.optionId} style={[styles.option, o.isCorrect && styles.correct]}>
          <Text style={[typography.secondary, styles.optionText]}>{o.text}</Text>
          {o.isCorrect ? <Text style={styles.correctText}>Correcta</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function QuestionRow({ question, index, total, canEdit, review, onRemove }: Props) {
  const { pending, busy } = review;
  const { questionId, prompt, isUsable } = question;
  const number = index + 1;
  const isMine = pending?.questionId === questionId;

  if (pending?.kind === 'order') {
    return isMine ? (
      <Card3D tone="amber" contentStyle={styles.card}>
        <Text accessibilityLiveRegion="polite" style={t.onLightStrong}>{`Moviendo: pregunta ${number} de ${total}`}</Text>
        <Text style={t.onLight}>{prompt}</Text>
        <View style={styles.actions}>
          <Button3D label="Subir" size="secondary" tone="ink" disabled={busy || index === 0} onPress={() => review.place(index - 1)} style={styles.action} />
          <Button3D label="Bajar" size="secondary" tone="ink" disabled={busy || number === total} onPress={() => review.place(index + 1)} style={styles.action} />
        </View>
      </Card3D>
    ) : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Poner en el lugar ${number}, donde está: ${spokenFront(prompt)}`}
        disabled={busy}
        onPressIn={tapFeedback}
        onPress={() => review.place(index)}
        style={[styles.row, styles.target]}
      >
        <Text style={styles.number}>{number}</Text>
        <Text numberOfLines={2} style={[typography.body, styles.grow]}>
          {prompt}
        </Text>
      </Pressable>
    );
  }

  // It opened while it was being written.
  if (isMine && !canEdit && review.dirty) {
    return (
      <Card3D tone="dark" contentStyle={styles.card}>
        <Text style={typography.secondary}>{`Lo que escribiste para la pregunta ${number}`}</Text>
        <Text selectable style={typography.body}>
          {pending.text}
        </Text>
        <Notice message={NOT_SAVED} />
        <Text style={typography.secondary}>{`Se queda así: ${prompt}`}</Text>
        <Button3D label="Cerrar edición" size="secondary" disabled={busy} onPress={review.discard} />
      </Card3D>
    );
  }

  if (isMine && canEdit) {
    return (
      <Card3D tone="dark" contentStyle={styles.card}>
        <TextField
          label={`Enunciado de la pregunta ${number}`}
          value={pending.text}
          onChangeText={review.write}
          multiline
          maxLength={MAX_PROMPT}
          editable={!busy}
        />
        <Text style={typography.secondary}>{`Original de la tarjeta: ${question.cardFront}`}</Text>
        <Options options={question.options} number={number} />
        {pending.text !== question.cardFront ? <TextLink label="Usar el original" onPress={() => review.write(question.cardFront)} /> : null}
        <View style={styles.actions}>
          <Button3D label="Guardar enunciado" size="secondary" disabled={busy} onPress={() => void review.flush()} style={styles.action} />
          {total > 1 ? (
            <Button3D label="Cambiar de lugar" size="secondary" tone="dark" disabled={busy} onPress={() => void review.startMoving(questionId)} style={styles.action} />
          ) : null}
        </View>
      </Card3D>
    );
  }

  const text = (
    <>
      <Text style={styles.number}>{number}</Text>
      <View style={styles.grow}>
        <Text style={typography.body}>{prompt}</Text>
        {isUsable ? null : <FieldError message="Su tarjeta cambió y ya no se puede usar. Quita esta pregunta." />}
      </View>
    </>
  );
  const spoken = `Pregunta ${number}. ${spokenFront(prompt)}`;
  if (!canEdit) {
    return (
      <View style={styles.block}>
        <View accessible accessibilityLabel={spoken} style={styles.line}>
          {text}
        </View>
        <Options options={question.options} number={number} />
      </View>
    );
  }
  return (
    <View style={[styles.block, !isUsable && styles.unusable]}>
      <View style={styles.line}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isUsable ? spoken : `${spoken}. Ya no se puede usar`}
          accessibilityHint="Abre la pregunta para editar su enunciado o cambiarla de lugar"
          disabled={busy}
          onPressIn={tapFeedback}
          onPress={() => void review.open(questionId)}
          onLongPress={total > 1 ? () => void review.startMoving(questionId) : undefined}
          style={styles.text}
        >
          {text}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Quitar la pregunta ${number}`}
          disabled={busy}
          onPressIn={tapFeedback}
          onPress={onRemove}
          style={styles.remove}
        >
          <CloseIcon color={colors.textOnDark} />
        </Pressable>
      </View>
      <Options options={question.options} number={number} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.surface,
  },
  block: { gap: 10, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.field, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.surface },
  line: { minHeight: sizes.minTouch, flexDirection: 'row', alignItems: 'center', gap: 12 },
  options: { gap: 6 },
  option: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
  },
  correct: { borderColor: colors.mint },
  optionText: { flexGrow: 1, flexShrink: 1, color: colors.textOnDark },
  correctText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.mint },
  target: { borderStyle: 'dashed', borderColor: colors.inputBorder },
  unusable: { borderColor: colors.amber },
  text: { flex: 1, minHeight: sizes.minTouch, flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, gap: 4 },
  number: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.amber },
  remove: {
    width: sizes.minTouch,
    height: sizes.minTouch,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceEdge,
  },
  card: { padding: 16, gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1 },
});
