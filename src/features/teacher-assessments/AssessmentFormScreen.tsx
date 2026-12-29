// Pantalla 30 · Crear evaluación (RF-18, CU-12), also to change the settings of one that exists. The title, which the
// server asks for, is not in the mockup. Visual reference: design/pantallas_png/30_Crear_evaluacion.png
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { SelectField } from '../../components/form/SelectField';
import { TextField } from '../../components/form/TextField';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { typography } from '../../theme';
import { SectionTitle, TeacherFrame } from '../teacher/parts';
import { DateTimeField } from './DateTimeField';
import { type AssessmentForm, decksOf, type FormSection, hasClosed, MAX_TITLE } from './form';
import type { useAssessmentForm } from './useAssessmentForm';

const EFFECTS = [
  { field: 'updatesCards', title: 'Las fallas vuelven a repaso', description: 'Sus tarjetas regresan a Aprendiendo' },
  { field: 'createsPlan', title: 'Plan de refuerzo', description: 'Se arma solo con los temas fallados' },
  { field: 'allowsRetake', title: 'Segunda oportunidad', description: 'Nueva evaluación si no llega al mínimo' },
  { field: 'showGrade', title: 'Mostrar la nota', description: 'El estudiante ve su calificación' },
] as const;

export const NO_DECKS = 
  'Esta sección aún no tiene mazos asignados. Abre un mazo en la pestaña Mazos, asígnalo a la sección y vuelve para crear la evaluación.';

export const LOCKED =
  'Tus estudiantes ya pueden presentarla o la presentaron. Por eso el mínimo de aciertos y lo que pasa con los resultados se quedan como están.';

/** In `days` days at that time of the phone. */
const dayAt = (days: number, hours: number, minutes: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours, minutes);
};

type Props = {
  title: string;
  submitLabel: string;
  /** Null when editing: `subtitle` tells which section and deck it is. */
  sections: FormSection[] | null;
  subtitle?: string;
  /** Fields that can no longer change: they are left out, with the reason. */
  locked?: string[];
  state: ReturnType<typeof useAssessmentForm>;
  onBack: () => void;
  onSubmit: () => void;
};

export function AssessmentFormScreen({ title, submitLabel, sections, subtitle, locked = [], state, onBack, onSubmit }: Props) {
  const { form, errors, message, busy, change } = state;
  const decks = decksOf(sections ?? [], form.sectionId);
  const effects = EFFECTS.filter(({ field }) => !locked.includes(field));
  const cards = decks.find((d) => d.deckId === form.deckId)?.cardCount;

  const number = (field: 'questionCount' | 'minMastery' | 'totalTimeMin' | 'timePerQuestionSec', label: string, placeholder?: string) => (
    <Half>
      <TextField
        label={label}
        value={form[field]}
        onChangeText={(text) => change({ [field]: text.replace(/\D/g, '') } as Partial<AssessmentForm>)}
        onBlur={field === 'questionCount' ? state.fitCount : undefined}
        keyboardType="number-pad"
        maxLength={4}
        placeholder={placeholder}
        editable={!busy}
        error={errors[field]}
      />
    </Half>
  );

  return (
    <TeacherFrame title={title} subtitle={subtitle} onBack={onBack}>
      {sections ? (
        <>
          <SelectField
            label="Sección"
            value={form.sectionId === null ? null : String(form.sectionId)}
            options={sections.map((s) => ({ value: String(s.sectionId), label: s.name }))}
            onChange={(value) => state.setSection(Number(value))}
            error={errors.sectionId}
          />
          {form.sectionId !== null && decks.length === 0 ? (
            <Notice message={NO_DECKS} />
          ) : (
            <SelectField
              label="Mazo"
              value={form.deckId === null ? null : String(form.deckId)}
              options={decks.map((d) => ({ value: String(d.deckId), label: d.name }))}
              onChange={(value) => state.setDeck(Number(value))}
              placeholder={form.sectionId === null ? 'Elige primero la sección' : 'Elegir'}
              error={errors.deckId}
            />
          )}
        </>
      ) : null}
      {locked.length > 0 ? <Notice message={LOCKED} /> : null}
      <TextField
        label="Título"
        value={form.title}
        onChangeText={(text) => change({ title: text })}
        maxLength={MAX_TITLE}
        editable={!busy}
        error={errors.title}
      />
      {sections || !locked.includes('minMastery') ? (
        <View style={styles.pair}>
          {sections ? number('questionCount', cards ? `Preguntas (de ${cards})` : 'Preguntas') : null}
          {locked.includes('minMastery') ? null : number('minMastery', 'Aciertos mínimos (%)')}
        </View>
      ) : null}
      {message?.tone === 'info' ? <Notice message={message.text} /> : null}
      <View style={styles.pair}>
        {number('totalTimeMin', 'Tiempo total (min)', 'Sin límite')}
        {number('timePerQuestionSec', 'Por pregunta (s)', 'Sin límite')}
      </View>
      <View style={styles.pair}>
        {locked.includes('opensAt') ? null : (
          <Half width={DATE_WIDTH}>
            <DateTimeField
              label="Abre"
              value={form.opensAt}
              // The error of the closing date may be about this one.
              onChange={(opensAt) => change({ opensAt, closesAt: form.closesAt })}
              empty="Al publicarla"
              start={dayAt(1, 8, 0)}
              error={errors.opensAt}
              disabled={busy}
            />
          </Half>
        )}
        <Half width={DATE_WIDTH}>
          <DateTimeField
            label="Cierra"
            value={form.closesAt}
            onChange={(closesAt) => change({ closesAt })}
            empty="Sin fecha aún"
            start={dayAt(7, 23, 59)}
            error={errors.closesAt}
            disabled={busy}
          />
        </Half>
      </View>
      {state.isPublished || (form.closesAt && !hasClosed(form)) ? null : (
        <Text style={typography.secondary}>
          {form.closesAt ? 'La fecha de cierre ya pasó: para publicarla hará falta una posterior.' : 'Para publicarla hará falta la fecha de cierre.'}
        </Text>
      )}
      {effects.length > 0 ? <SectionTitle>Qué pasa con los resultados</SectionTitle> : null}
      <View style={styles.effects}>
        {effects.map(({ field, ...texts }) => (
          <OptionRow key={field} kind="checkbox" {...texts} selected={form[field]} onPress={() => change({ [field]: !form[field] })} />
        ))}
      </View>
      {message?.tone === 'error' ? <Notice tone="error" message={message.text} /> : null}
      <Button3D label={busy ? 'Guardando…' : submitLabel} tone="amber" disabled={busy} onPress={onSubmit} />
    </TeacherFrame>
  );
}

/** The browser's date input does not fit in half a phone. */
const DATE_WIDTH = Platform.OS === 'web' ? 260 : 150;

/** Two in a row, or one when they do not fit because the phone's letter is large. */
function Half({ width = 150, children }: { width?: number; children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  return <View style={[styles.half, { flexBasis: width * Math.max(1, fontScale) }]}>{children}</View>;
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  half: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  effects: { gap: 10 },
});
