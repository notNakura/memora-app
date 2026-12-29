import { useState, type Ref } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { colors, sizes, typography } from '../../theme';
import { EyeIcon, EyeOffIcon } from '../icons';
import { FieldError } from './FieldError';
import { fieldStyles } from './fieldStyles';

type Props = Omit<TextInputProps, 'style'> & {
  label: string;
  error?: string;
  /** What the field asks for, said before anything fails. The error takes its place. */
  hint?: string;
  ref?: Ref<TextInputInstance>;
};

/** With `secureTextEntry` it brings its own button to show and hide what is written. */
export function TextField({ label, error, hint, onFocus, onBlur, secureTextEntry = false, ...input }: Props) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);

  const toggleShown = () => {
    AccessibilityInfo.announceForAccessibility(shown ? 'Contraseña oculta' : 'Contraseña visible');
    setShown(!shown);
  };

  return (
    <View style={fieldStyles.group}>
      <Text style={fieldStyles.label} nativeID={`${label}-label`}>
        {label}
      </Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          aria-labelledby={`${label}-label`}
          aria-invalid={!!error}
          placeholderTextColor={colors.textSecondaryOnDark}
          selectionColor={colors.amber}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            fieldStyles.box,
            fieldStyles.text,
            input.multiline && fieldStyles.multiline,
            (focused || error) && fieldStyles.focused,
            input.editable === false && fieldStyles.disabled,
            secureTextEntry && styles.withToggle,
          ]}
          secureTextEntry={secureTextEntry && !shown}
          // While it is shown the keyboard would treat the password as any other text.
          {...(secureTextEntry && { autoCapitalize: 'none', autoCorrect: false, spellCheck: false })}
          {...input}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            onPress={toggleShown}
            style={styles.toggle}
          >
            {shown ? <EyeOffIcon color={colors.textOnDark} /> : <EyeIcon color={colors.textOnDark} />}
          </Pressable>
        ) : null}
      </View>
      {hint && !error ? <Text style={typography.secondary}>{hint}</Text> : null}
      <FieldError message={error} />
    </View>
  );
}

const TOGGLE_WIDTH = sizes.minTouch + 8;

const styles = StyleSheet.create({
  withToggle: { paddingRight: TOGGLE_WIDTH },
  toggle: { position: 'absolute', top: 0, right: 0, bottom: 0, width: TOGGLE_WIDTH, alignItems: 'center', justifyContent: 'center' },
});
