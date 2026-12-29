// Requests waiting for a teacher or an administrator (screens 5 and 22 list them with "Por confirmar"), and what to expect:
// it comes from the user, so it is still there when the application opens again.
// No mockup draws this state; it uses the dark row and the mint chip of screen 33 ("Verificado").
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { colors, fonts, radius, typography } from '../../theme';
import type { PendingRequest } from './pendingRequests';

type Props = {
  items: PendingRequest[];
  /** Asks the server whether somebody already answered. Resolves to false when it could not be asked. */
  onRefresh: () => Promise<boolean>;
};

export function PendingList({ items, onRefresh }: Props) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const refresh = async () => {
    setChecking(true);
    setResult(null);
    const asked = await onRefresh();
    // When it was approved this list goes away, or the start screen of the role opens.
    setResult(asked ? 'Todavía no hay respuesta.' : 'No pudimos actualizar. Revisa tu conexión a internet e intenta de nuevo.');
    setChecking(false);
  };
  if (items.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={styles.heading}>
        Solicitudes enviadas
      </Text>
      {items.map((item) => (
        <View key={item.key} accessible accessibilityLabel={`${item.label}. Por confirmar`} style={styles.row}>
          <Text style={styles.label}>{item.label}</Text>
          <Text style={styles.chip}>Por confirmar</Text>
        </View>
      ))}
      <Text style={typography.secondary}>
        {`Falta que ${items.every((i) => i.byInstitution) ? 'la institución' : 'tu profesor o la institución'} ${items.length === 1 ? 'la apruebe' : 'las apruebe'}. Cuando pase, podrás entrar con solo abrir Memora: no hace falta enviar el código otra vez. Si tarda, escríbele a quien te dio el código.`}
      </Text>
      <Button3D label={checking ? 'Actualizando…' : 'Actualizar'} size="secondary" tone="dark" disabled={checking} onPress={() => void refresh()} style={styles.refresh} />
      <View accessibilityLiveRegion="polite">{result ? <Text style={typography.secondary}>{result}</Text> : null}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  refresh: { alignSelf: 'flex-start' },
  heading: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.textSecondaryOnDark },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: colors.surfaceEdge,
    backgroundColor: colors.surface,
  },
  label: { flex: 1, minWidth: 120, fontFamily: fonts.body, fontSize: 15, color: colors.textOnDark },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.mint,
    color: colors.textOnLight,
    fontFamily: fonts.bodySemi,
    fontSize: 12,
  },
});
