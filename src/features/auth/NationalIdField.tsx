// Cédula of step 3 (RF-01): V or E is chosen and only the numbers are written. The value is always "V-20000001", the format
// the server keeps, so what is pasted with its letter and dots works too.
import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { FieldError } from '../../components/form/FieldError';
import { fieldStyles } from '../../components/form/fieldStyles';
import { tapFeedback } from '../../components/feedback';
import { colors, fonts, radius, sizes, typography } from '../../theme';

const LETTERS = [
  { value: 'V', name: 'V, venezolana' },
  { value: 'E', name: 'E, extranjera' },
];
const LABEL = 'Cédula de identidad';
const HINT = 'Elige V o E y escribe solo los números.';

const letterOf = (value: string) => (value.startsWith('E') ? 'E' : 'V');
const digitsOf = (value: string) => value.replace(/\D/g, '');

/** The letter counts right before the numbers or alone at the start; anything else written around them does not. */
function read(text: string, letter: string): string {
  const written = /([VE])[\s.-]*\d/i.exec(text) ?? /^\s*([VE])/i.exec(text);
  return `${written ? written[1].toUpperCase() : letter}-${digitsOf(text)}`;
}

type Props = { value: string; onChange: (value: string) => void; error?: string; ref?: Ref<TextInputInstance> };

export function NationalIdField({ value, onChange, error, ref }: Props) {
  const [focused, setFocused] = useState(false);
  const letter = letterOf(value);
  return (
    <View style={fieldStyles.group}>
      <Text style={fieldStyles.label} nativeID="national-id-label">
        {LABEL}
      </Text>
      <View style={styles.row}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Tipo de cédula" style={styles.letters}>
          {LETTERS.map((option) => {
            const selected = option.value === letter;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.name}
                // Not accessibilityState: the web does not pass that one on.
                aria-checked={selected}
                onPressIn={tapFeedback}
                onPress={() => onChange(`${option.value}-${digitsOf(value)}`)}
                style={[styles.letter, selected && styles.letterOn]}
              >
                <Text style={[styles.letterText, selected && styles.letterTextOn]}>{option.value}</Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          ref={ref}
          accessibilityLabel={LABEL}
          accessibilityHint={error ?? HINT}
          aria-labelledby="national-id-label"
          aria-invalid={!!error}
          value={digitsOf(value)}
          onChangeText={(text) => onChange(read(text, letter))}
          placeholder="20000001"
          placeholderTextColor={colors.textSecondaryOnDark}
          selectionColor={colors.amber}
          keyboardType="number-pad"
          autoCorrect={false}
          autoComplete="off"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[fieldStyles.box, fieldStyles.text, styles.input, (focused || error) && fieldStyles.focused]}
        />
      </View>
      {error ? null : <Text style={typography.secondary}>{HINT}</Text>}
      <FieldError message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  letters: { flexDirection: 'row', gap: 6 },
  letter: {
    minWidth: sizes.minTouch + 4,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  letterOn: { borderColor: colors.amber, backgroundColor: colors.amber },
  letterText: { fontFamily: fonts.displaySemi, fontSize: 18, color: colors.textOnDark },
  letterTextOn: { color: colors.textOnLight, textDecorationLine: 'underline' },
  input: { flex: 1, minWidth: 0 },
});
