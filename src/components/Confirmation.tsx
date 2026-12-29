// Question before an action that cannot be undone with one tap, in the place of the button that asked for it: what is asked,
// what will happen, and the two ways out.
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { typography } from '../theme';
import { Button3D } from './Button3D';
import { Notice } from './Notice';
import { useRevealed } from './Reveal';
import { TextLink } from './TextLink';

type Props = {
  title: string;
  /** What will happen. */
  message: string;
  confirmLabel: string;
  busy: boolean;
  /** Why it could not be done: it is read here, where it was asked. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** Between the question and what will happen: who it is about. */
  children?: ReactNode;
};

export function Confirmation({ title, message, confirmLabel, busy, error, onConfirm, onCancel, children }: Props) {
  const revealed = useRevealed();
  // iOS has no live regions.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(`${title} ${message}`);
  }, [title, message]);
  return (
    <View {...revealed} accessibilityLiveRegion="polite" style={styles.panel}>
      <Text accessibilityRole="header" style={typography.heading}>
        {title}
      </Text>
      {children}
      <Notice message={message} />
      {error ? <Notice tone="error" message={error} /> : null}
      <Button3D label={confirmLabel} tone="amber" disabled={busy} onPress={onConfirm} />
      {/* Once sent it can no longer be cancelled. */}
      {busy ? null : <TextLink label="Cancelar" onPress={onCancel} style={styles.cancel} />}
    </View>
  );
}

type NewCodeProps = Pick<Props, 'busy' | 'error' | 'onConfirm' | 'onCancel'>;

/** The same question for the code of a section and of the institution (CU-37 5a). */
export const NewCodeConfirmation = (props: NewCodeProps) => (
  <Confirmation
    title="¿Generar un código nuevo?"
    message="El código, el enlace y el QR anteriores dejarán de funcionar y no se pueden recuperar. Quien ya entró sigue dentro."
    confirmLabel="Sí, generar código nuevo"
    {...props}
  />
);

const styles = StyleSheet.create({
  panel: { gap: 12 },
  cancel: { alignItems: 'center', alignSelf: 'center' },
});
