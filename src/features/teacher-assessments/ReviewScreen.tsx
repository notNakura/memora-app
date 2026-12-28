// Pantalla 31 · Revisar preguntas (RF-40, RF-41, CU-12, CU-25): the questions of a draft and its publication. Once
// published, what can still be changed. Visual reference: design/pantallas_png/31_Revisar_preguntas.png
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Notice } from '../../components/Notice';
import type { Assessment, AvailableCard, Question } from '../../services/api/teacherAssessments';
import { colors, spacing, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { ScreenHeader } from '../onboarding/ScreenHeader';
import { plural } from '../teacher/texts';
import { AddQuestions } from './AddQuestions';
import { DateTimeField } from './DateTimeField';
import { QuestionRow } from './QuestionRow';
import { datesText, fromServer, momentText, STATUS } from './texts';
import { canEditQuestions, type Review } from './useReview';

type Asking = 'publish' | 'close' | 'reopen' | 'add' | { remove: Question; number: number };

type Props = {
  assessment: Assessment;
  review: Review;
  /** Why what is shown may be old, when it could not be loaded again. */
  outdated: string | null;
  /** What is being written has to survive it, also when it fails. */
  onRefresh: () => void;
  loadCards: () => Promise<AvailableCard[]>;
  onBack: () => void;
  onSettings: () => void;
  onKeepDraft: () => void;
};

/** Who gets it and when (CU-12 step 9). */
export function publishText({ studentCount, sectionName, subjectName, opensAt, closesAt }: Assessment, now = new Date()): string {
  const section = `${sectionName} de ${subjectName}`;
  const who =
    studentCount === 0
      ? `${section} aún no tiene estudiantes: la verán cuando entren.`
      : `La ${studentCount === 1 ? 'verá el único estudiante' : `verán los ${studentCount} estudiantes`} de ${section}.`;
  const opens = fromServer(opensAt);
  const when = opens && Date.parse(opens) > now.getTime() ? `Abre el ${momentText(opens)}` : 'Abre apenas la publiques';
  return `${who} ${when} y cierra el ${momentText(fromServer(closesAt) as string)}. Cuando abra, sus preguntas ya no se podrán cambiar.`;
}

const isPast = (closesAt: string) => Date.parse(`${closesAt}Z`) <= Date.now();
const nextWeek = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59);
};

export function ReviewScreen({ assessment, review, outdated, onRefresh, loadCards, onBack, onSettings, onKeepDraft }: Props) {
  const { phase, title, questions, closesAt, submittedCount, studentCount } = assessment;
  const { pending, message, busy } = review;
  const [asking, setAsking] = useState<Asking | null>(null);
  const [newClose, setNewClose] = useState<string | null>(null);
  const canEdit = canEditQuestions(assessment);
  const shown = useMemo(() => {
    if (pending?.kind !== 'order') return questions;
    const byId = new Map(questions.map((q) => [q.questionId, q]));
    return pending.order.flatMap((id) => byId.get(id) ?? []);
  }, [questions, pending]);

  const ask = (what: Asking | null) => {
    review.clearMessage();
    setAsking(what);
  };
  const openSettings = () => {
    review.clearMessage();
    onSettings();
  };
  /** What is pending goes first; if it cannot be saved, its reason stays on the screen. */
  const askAfterSaving = async (what: Asking) => {
    if (await review.flush()) ask(what);
  };
  const confirm = async (work: () => Promise<boolean>) => {
    if (await work()) setAsking(null);
  };
  const remove = (question: Question, number: number) =>
    question.isPromptEdited ? ask({ remove: question, number }) : void review.removeQuestion(question.questionId, number);

  const missingClose = closesAt === null || isPast(closesAt);
  const problem = message?.tone === 'error' ? <Notice tone="error" message={message.text} /> : null;
  const removing = asking !== null && typeof asking === 'object' ? asking : null;

  return (
    <SafeAreaView style={styles.safe}>
      <FlatList
        data={shown}
        extraData={review}
        keyExtractor={(q) => String(q.questionId)}
        renderItem={({ item, index }) => (
          <QuestionRow question={item} index={index} total={shown.length} canEdit={canEdit} review={review} onRemove={() => remove(item, index + 1)} />
        )}
        style={styles.list}
        contentContainerStyle={[styles.column, styles.content]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader title={phase === 'draft' ? 'Revisar preguntas' : 'Evaluación'} onBack={onBack} fontSize={28} />
            <Text style={typography.secondary}>{`${STATUS[phase]} · ${title} · ${plural(questions.length, 'pregunta', 'preguntas')}`}</Text>
            <Text style={typography.secondary}>{datesText(assessment)}</Text>
            {phase === 'open' || phase === 'closed' ? (
              <Text style={typography.secondary}>{`${submittedCount} de ${plural(studentCount, 'estudiante la presentó', 'estudiantes la presentaron')}`}</Text>
            ) : null}
            {outdated ? (
              <>
                <Notice tone="error" message={`No pudimos actualizar la evaluación: puede que falten tus últimos cambios. ${outdated}`} />
                <Button3D label="Actualizar" size="secondary" tone="dark" onPress={onRefresh} />
              </>
            ) : null}
            {pending?.kind === 'order' ? (
              <Notice message="Toca el lugar donde quieres ponerla, o usa Subir y Bajar. Después guarda el orden." />
            ) : (
              <View style={styles.actions}>
                {phase === 'closed' ? null : (
                  <Button3D label="Cambiar datos" size="secondary" tone="dark" disabled={busy} onPress={openSettings} style={styles.action} />
                )}
                {canEdit ? (
                  <Button3D
                    label="Agregar"
                    accessibilityLabel="Agregar preguntas"
                    size="secondary"
                    tone="dark"
                    disabled={busy}
                    onPress={() => void askAfterSaving('add')}
                    style={styles.action}
                  />
                ) : null}
              </View>
            )}
            {canEdit ? null : (
              <Text style={typography.secondary}>
                {phase === 'closed' ? 'Ya cerró. Reábrela con otra fecha de cierre para cambiar sus datos.' : 'Ya abrió: sus preguntas no se pueden cambiar.'}
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={<Text style={typography.body}>No tiene preguntas. Agrega al menos una para publicarla.</Text>}
        ListFooterComponent={
          canEdit && shown.length > 1 && pending === null ? (
            <Text style={[typography.secondary, styles.hint]}>Toca una pregunta para editarla. Mantenla presionada para cambiar el orden.</Text>
          ) : undefined
        }
      />
      <View style={[styles.column, styles.footer]}>
        {asking === null && message ? <Notice tone={message.tone} message={message.text} /> : null}
        {pending?.kind === 'order' ? (
          <>
            <Button3D label="Cancelar" size="secondary" tone="dark" disabled={busy} onPress={review.cancelMoving} />
            <Button3D label={busy ? 'Guardando…' : 'Guardar orden'} tone="amber" disabled={busy} onPress={() => void review.flush()} />
          </>
        ) : phase === 'draft' ? (
          <>
            <Button3D label="Guardar borrador" size="secondary" tone="dark" disabled={busy} onPress={onKeepDraft} />
            <Button3D label="Publicar evaluación" tone="teal" disabled={busy || questions.length === 0} onPress={() => void askAfterSaving('publish')} />
          </>
        ) : phase === 'closed' ? (
          <Button3D label="Reabrir evaluación" tone="teal" disabled={busy} onPress={() => ask('reopen')} />
        ) : (
          <Button3D label="Cerrar evaluación" size="secondary" tone="dark" disabled={busy} onPress={() => void askAfterSaving('close')} />
        )}
      </View>

      {asking === 'add' ? <AddQuestions load={loadCards} count={questions.length} review={review} onClose={() => setAsking(null)} /> : null}
      <Sheet visible={asking === 'publish'} title={missingClose ? 'Falta la fecha de cierre' : '¿Publicar la evaluación?'} onClose={() => ask(null)}>
        <Text style={typography.body}>
          {missingClose
            ? closesAt === null
              ? 'Tus estudiantes necesitan saber hasta cuándo pueden presentarla.'
              : 'La fecha de cierre ya pasó: elige una posterior.'
            : publishText(assessment)}
        </Text>
        {problem}
        {missingClose ? (
          <Button3D
            label="Fijar la fecha"
            tone="amber"
            onPress={() => {
              setAsking(null);
              openSettings();
            }}
          />
        ) : (
          <Button3D label={busy ? 'Publicando…' : 'Publicar'} tone="teal" disabled={busy} onPress={() => void confirm(review.publish)} />
        )}
        <Button3D label="Seguir revisando" size="secondary" tone="dark" onPress={() => ask(null)} />
      </Sheet>
      <Sheet visible={asking === 'close'} title="¿Cerrar la evaluación?" onClose={() => ask(null)}>
        <Text style={typography.body}>
          {`Nadie más podrá empezarla. ${submittedCount} de ${plural(studentCount, 'estudiante ya la presentó', 'estudiantes ya la presentaron')}. Podrás reabrirla con otra fecha de cierre.`}
        </Text>
        {problem}
        <Button3D label="Dejarla como está" onPress={() => ask(null)} />
        <Button3D label={busy ? 'Cerrando…' : 'Cerrar ahora'} size="secondary" tone="dark" disabled={busy} onPress={() => void confirm(review.close)} />
      </Sheet>
      <Sheet visible={asking === 'reopen'} title="Reabrir la evaluación" onClose={() => ask(null)}>
        <Text style={typography.body}>
          Se abre de inmediato, aunque la hayas cerrado antes de su hora de apertura. Tus estudiantes podrán presentarla hasta la nueva fecha de cierre.
        </Text>
        <DateTimeField label="Nuevo cierre" value={newClose} onChange={setNewClose} empty="Elegir" start={nextWeek()} disabled={busy} />
        {problem}
        <Button3D
          label={busy ? 'Reabriendo…' : 'Reabrir'}
          tone="teal"
          disabled={busy || newClose === null}
          onPress={() => newClose && void confirm(() => review.reopen(newClose))}
        />
      </Sheet>
      <Sheet visible={removing !== null} title={`¿Quitar la pregunta ${removing?.number}?`} onClose={() => ask(null)}>
        <Text style={typography.body}>Se pierde el enunciado que escribiste. Su tarjeta sigue en el mazo y la podrás agregar de nuevo.</Text>
        {problem}
        <Button3D label="Conservar pregunta" onPress={() => ask(null)} />
        <Button3D
          label={busy ? 'Quitando…' : 'Quitar pregunta'}
          size="secondary"
          tone="dark"
          disabled={busy}
          onPress={() => removing && void confirm(() => review.removeQuestion(removing.remove.questionId, removing.number))}
        />
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.appBackground },
  column: { width: '100%', maxWidth: 560 + 2 * spacing.screenX, alignSelf: 'center', paddingHorizontal: spacing.screenX },
  list: { flex: 1 },
  content: { paddingTop: 20, paddingBottom: 20, gap: 10 },
  header: { gap: 8, marginBottom: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  action: { flexGrow: 1 },
  hint: { textAlign: 'center', marginTop: 4 },
  footer: { paddingVertical: 12, gap: 12 },
});
