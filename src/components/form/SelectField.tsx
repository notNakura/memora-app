// Field that opens a sheet of OptionRows (React Native has no native <select>).
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '../../theme';
import { ChevronDownIcon } from '../icons';
import { OptionRow } from '../OptionRow';
import { FieldError } from './FieldError';
import { fieldStyles } from './fieldStyles';

export type SelectOption<V extends string> = { value: V; label: string };

type Props<V extends string> = {
  label: string;
  value: V | null;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
};

export function SelectField<V extends string>({ label, value, options, onChange, placeholder = 'Elegir', error, disabled = false }: Props<V>) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={[fieldStyles.group, styles.flex]}>
      <Text style={fieldStyles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? 'sin indicar'}`}
        accessibilityHint={error ?? 'Abre la lista de opciones'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[fieldStyles.box, fieldStyles.row, styles.value, error ? fieldStyles.focused : null, disabled && fieldStyles.disabled]}
      >
        <Text style={[fieldStyles.text, styles.flex, !current && fieldStyles.placeholder]}>
          {current?.label ?? placeholder}
        </Text>
        <ChevronDownIcon color={colors.textOnDark} />
      </Pressable>
      <FieldError message={error} />

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          {/* Next to the options, not around them: VoiceOver does not reach what is inside another accessible element. */}
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
          <View style={styles.sheet}>
            <Text accessibilityRole="header" style={typography.heading}>
              {label}
            </Text>
            <ScrollView accessibilityRole="radiogroup" contentContainerStyle={styles.list}>
              {options.map((o) => (
                <OptionRow
                  key={o.value}
                  title={o.label}
                  selected={o.value === value}
                  onPress={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Room for a value of several lines (large letter, long names).
  value: { paddingVertical: 8 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(3,5,15,0.7)' },
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.appBackground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    padding: spacing.screenX,
    paddingBottom: spacing.block * 2,
    gap: 16,
  },
  list: { gap: 10 },
});
