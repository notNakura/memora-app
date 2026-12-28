// Day and time in one field. Like DateField, the native picker on the phone and the browser's input on the web.
import DateTimePicker from '@react-native-community/datetimepicker';
import { createElement, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { FieldError } from '../../components/form/FieldError';
import { fieldStyles } from '../../components/form/fieldStyles';
import { CalendarIcon } from '../../components/icons';
import { TextLink } from '../../components/TextLink';
import { colors, fonts, radius } from '../../theme';
import { Sheet } from '../academic/parts';
import { localDay } from '../decks/deckList';
import { momentText } from './texts';

type Props = {
  label: string;
  /** ISO with zone. */
  value: string | null;
  onChange: (iso: string | null) => void;
  /** What it means without a date ("Al publicarla"). */
  empty: string;
  /** Where the picker starts without a date. */
  start: Date;
  error?: string;
  disabled?: boolean;
};

export function DateTimeField({ label, value, onChange, empty, start, error, disabled = false }: Props) {
  const [picking, setPicking] = useState<{ mode: 'date' | 'time' | 'datetime'; date: Date } | null>(null);

  if (Platform.OS === 'web') {
    const date = value ? new Date(value) : null;
    return (
      <View style={fieldStyles.group}>
        <Text style={fieldStyles.label}>{value ? label : `${label} (${empty.toLowerCase()})`}</Text>
        {createElement('input', {
          type: 'datetime-local',
          'aria-label': label,
          'aria-invalid': !!error,
          disabled,
          value: date ? `${localDay(date)}T${date.toTimeString().slice(0, 5)}` : '',
          onChange: (e: { target: { value: string } }) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null),
          style: { ...webInputStyle, borderColor: error ? colors.amber : colors.inputBorder },
        })}
        <FieldError message={error} />
      </View>
    );
  }

  const finish = (date: Date) => {
    date.setSeconds(0, 0);
    setPicking(null);
    onChange(date.toISOString());
  };
  const open = () => setPicking({ mode: Platform.OS === 'ios' ? 'datetime' : 'date', date: value ? new Date(value) : start });
  return (
    <View style={fieldStyles.group}>
      <Text style={fieldStyles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? momentText(value) : empty}`}
        accessibilityHint={error ?? 'Abre el calendario y la hora'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open}
        style={[fieldStyles.box, fieldStyles.row, { paddingHorizontal: 12 }, error ? fieldStyles.focused : null]}
      >
        <Text style={[fieldStyles.text, { flex: 1 }, !value && fieldStyles.placeholder]}>{value ? momentText(value) : empty}</Text>
        <CalendarIcon color={colors.textOnDark} />
      </Pressable>
      <FieldError message={error} />
      {value && !disabled ? <TextLink label={`Quitar la fecha: ${empty.toLowerCase()}`} onPress={() => onChange(null)} /> : null}
      {picking && Platform.OS === 'android' ? (
        // Android asks for the day and then for the time.
        <DateTimePicker
          key={picking.mode}
          mode={picking.mode}
          value={picking.date}
          is24Hour
          onValueChange={(_, date) => (picking.mode === 'date' ? setPicking({ mode: 'time', date }) : finish(date))}
          onDismiss={() => setPicking(null)}
        />
      ) : null}
      {picking && Platform.OS === 'ios' ? (
        <Sheet visible title={label} onClose={() => setPicking(null)}>
          <DateTimePicker
            mode="datetime"
            display="spinner"
            value={picking.date}
            onValueChange={(_, date) => setPicking({ mode: 'datetime', date })}
            themeVariant="dark"
            locale="es-VE"
          />
          <Button3D label="Usar esta fecha" onPress={() => finish(picking.date)} />
        </Sheet>
      ) : null}
    </View>
  );
}

const webInputStyle = {
  boxSizing: 'border-box',
  minHeight: 54,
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
