// Pantalla 20 · Reportar error (CU-16, RF-15, RF-23). It opens over the card, which stays as it was.
// Visual reference: design/pantallas_png/20_Reportar_error.png
import { useRef, useState } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { FieldError } from '../../components/form/FieldError';
import { TextField } from '../../components/form/TextField';
import { IconButton3D } from '../../components/IconButton3D';
import { CloseIcon } from '../../components/icons';
import { Notice } from '../../components/Notice';
import { OptionRow } from '../../components/OptionRow';
import { TextLink } from '../../components/TextLink';
import type { ReportReason } from '../../services/api/reports';
import { colors, fonts, spacing, typography } from '../../theme';
import { spokenFront } from '../review/cardContent';
import { DESCRIPTION_MAX, REASONS, type Report, type ReportableCard } from './reportCard';

export const REPORT_TEXTS = {
  saved: 'Guardamos tu reporte y lo enviaremos cuando haya conexión.',
  noReason: 'Elige qué está mal en la tarjeta.',
  effect:
    'El autor del mazo recibe el reporte y, si es contenido inapropiado, también el administrador de la institución. Si se corrige la tarjeta, se actualiza para todos y nadie pierde su progreso.',
};

type Props = {
  card: ReportableCard;
  /** Resolves to why it could not be saved, or null when it is. */
  onSend: (report: Report) => Promise<string | null>;
  onClose?: () => void;
};

/** "Reportar error" under a card, with its screen. What was written stays if the person closes it without sending. */
export function ReportError({ card, onSend, onClose }: Props) {
  const [phase, setPhase] = useState<'closed' | 'open' | 'sent'>('closed');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [description, setDescription] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  const reduceMotion = useReducedMotion();
  const noReason = problem === REPORT_TEXTS.noReason;

  const close = (next: 'closed' | 'sent' = 'closed') => {
    onClose?.();
    setProblem(null);
    setPhase(next);
  };
  const send = async () => {
    if (sending.current) return;
    if (!reason) return setProblem(REPORT_TEXTS.noReason);
    sending.current = true;
    const failure = await onSend({ reason, description });
    if (failure) {
      sending.current = false;
      return setProblem(failure);
    }
    close('sent');
    AccessibilityInfo.announceForAccessibility(REPORT_TEXTS.saved);
  };

  if (phase === 'sent') return <Notice message={REPORT_TEXTS.saved} />;
  return (
    <>
      <TextLink label="Reportar error" accessibilityLabel={`Reportar error en «${spokenFront(card.front)}»`} onPress={() => setPhase('open')} style={styles.link} />
      <Modal visible={phase === 'open'} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={() => close()}>
        <SafeAreaView accessibilityViewIsModal style={styles.screen}>
          <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <View style={styles.header}>
                <IconButton3D accessibilityLabel="Cerrar sin enviar" onPress={() => close()}>
                  <CloseIcon color={colors.textOnDark} />
                </IconButton3D>
                <Text accessibilityRole="header" style={styles.title}>
                  Reportar error
                </Text>
              </View>
              <Card3D contentStyle={styles.card}>
                <Text style={styles.secondary}>{card.topic}</Text>
                <Text accessibilityLabel={spokenFront(card.front)} style={styles.front}>
                  {card.front}
                </Text>
                <Text style={styles.secondary}>{`Respuesta: ${card.back}`}</Text>
              </Card3D>
              <View accessibilityRole="radiogroup" accessibilityLabel="¿Qué está mal?" style={styles.reasons}>
                <Text accessibilityRole="header" style={typography.heading}>
                  ¿Qué está mal?
                </Text>
                {REASONS.map((r) => (
                  <OptionRow
                    key={r.reason}
                    title={r.label}
                    selected={reason === r.reason}
                    onPress={() => {
                      setReason(r.reason);
                      setProblem(null);
                    }}
                  />
                ))}
                <FieldError message={noReason ? REPORT_TEXTS.noReason : undefined} />
              </View>
              <TextField
                label="Detalle (opcional)"
                value={description}
                onChangeText={setDescription}
                multiline
                maxLength={DESCRIPTION_MAX}
              />
              <Text style={styles.effect}>{REPORT_TEXTS.effect}</Text>
              <View style={styles.send}>
                {problem && !noReason ? <Notice tone="error" message={problem} /> : null}
                <Button3D label="Enviar reporte" onPress={() => void send()} />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'center', marginVertical: -8 },
  screen: { flex: 1, backgroundColor: colors.appBackground },
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 18,
    paddingHorizontal: spacing.screenX,
    paddingTop: 20,
    paddingBottom: 28,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  title: { flexShrink: 1, fontFamily: fonts.display, fontSize: 28, color: colors.textOnDark },
  card: { gap: 8 },
  front: { fontFamily: fonts.displaySemi, fontSize: 20, lineHeight: 25, color: colors.textOnLight },
  secondary: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondaryOnLight },
  reasons: { gap: 10 },
  effect: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, color: colors.textSecondaryOnDark },
  send: { marginTop: 'auto', gap: 12 },
});
