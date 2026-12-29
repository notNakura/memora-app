// Date field shown as DD/MM/AAAA. Uses the native picker on Android/iOS; the web build uses the
// browser date input because @react-native-community/datetimepicker has no web implementation.
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { createElement, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius } from '../../theme';
import { CalendarIcon } from '../icons';
import { TextLink } from '../TextLink';
import { FieldError } from './FieldError';
import { fieldStyles } from './fieldStyles';

type Props = {
  label: string;
  /** ISO date YYYY-MM-DD, as stored in app_user.birth_date. */
  value: string | null;
  onChange: (isoDate: string) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  /** Makes the date optional: with one, it can be taken off. */
  onClear?: () => void;
  /** What it means without a date ("No vence"). */
  empty?: string;
  error?: string;
};

export const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const formatDisplayDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const fromIsoDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function DateField({ label, value, onChange, minimumDate, maximumDate, onClear, empty = 'DD/MM/AAAA', error }: Props) {
  const [open, setOpen] = useState(false);
  const below = (
    <>
      <FieldError message={error} />
      {value && onClear ? (
        <TextLink label="Quitar la fecha" accessibilityLabel={`Quitar la fecha: ${label}`} onPress={onClear} style={styles.clear} />
      ) : null}
    </>
  );

  if (Platform.OS === 'web') {
    return (
      <View style={[fieldStyles.group, styles.flex]}>
        <Text style={fieldStyles.label}>{label}</Text>
        {createElement('input', {
          type: 'date',
          'aria-label': label,
          'aria-invalid': !!error,
          value: value ?? '',
          min: minimumDate ? toIsoDate(minimumDate) : undefined,
          max: maximumDate ? toIsoDate(maximumDate) : undefined,
          onChange: (e: { target: { value: string } }) => (e.target.value ? onChange(e.target.value) : onClear?.()),
          style: { ...webInputStyle, borderColor: error ? colors.amber : colors.inputBorder },
        })}
        {!value && onClear ? <Text style={styles.empty}>{empty}</Text> : null}
        {below}
      </View>
    );
  }

  const handleChange = (event: DateTimePickerEvent, date?: Date) => {
    setOpen(Platform.OS === 'ios');
    if (event.type === 'set' && date) onChange(toIsoDate(date));
    if (event.type === 'dismissed') setOpen(false);
  };

  return (
    <View style={[fieldStyles.group, styles.flex]}>
      <Text style={fieldStyles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatDisplayDate(value) : (onClear ? empty.toLowerCase() : 'sin indicar')}`}
        accessibilityHint={error ?? 'Abre el calendario'}
        onPress={() => setOpen(true)}
        style={[fieldStyles.box, fieldStyles.row, styles.compact, error ? fieldStyles.focused : null]}
      >
        <Text style={[fieldStyles.text, styles.flex, !value && fieldStyles.placeholder]}>
          {value ? formatDisplayDate(value) : empty}
        </Text>
        <CalendarIcon color={colors.textOnDark} />
      </Pressable>
      {open && (
        <DateTimePicker
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          value={value ? fromIsoDate(value) : (maximumDate ?? new Date())}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={handleChange}
          themeVariant="dark"
          locale="es-VE"
        />
      )}
      {below}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  compact: { paddingHorizontal: 12 },
  clear: { alignSelf: 'flex-start' },
  empty: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondaryOnDark },
});

const webInputStyle = {
  boxSizing: 'border-box',
  height: 54,
  minWidth: 0,
  width: '100%',
  borderRadius: radius.field,
  borderWidth: 2,
  borderStyle: 'solid',
  background: colors.surface,
  padding: '0 12px',
  fontFamily: fonts.body,
  fontSize: 15,
  color: colors.textOnDark,
  colorScheme: 'dark',
};
