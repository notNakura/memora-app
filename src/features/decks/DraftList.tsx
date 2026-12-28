// Decks of the person not published yet, at the top of Míos (17).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { DraftSummary } from '../../services/sync';
import { colors, fonts, radius, typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { plural } from '../teacher/texts';

const STATUS: Record<DraftSummary['status'], (reason: string | null) => string> = {
  draft: () => 'Borrador en este teléfono',
  queued: () => 'Borrador. Se publicará solo cuando haya conexión.',
  sent: () => 'Enviado. Falta confirmar si se publicó; lo sabremos cuando haya conexión.',
  rejected: (reason) => `No se publicó. ${reason}`,
};
const nameOf = (draft: DraftSummary) => draft.name || 'Mazo sin nombre';

type Props = {
  drafts: DraftSummary[];
  /** Opens it in Nuevo mazo (19). */
  onOpen: (draftId: string) => void;
  onDelete: (draftId: string) => void;
};

export function DraftList({ drafts, onOpen, onDelete }: Props) {
  const [asked, setAsked] = useState<DraftSummary | null>(null);
  return (
    <>
      {drafts.map((draft) => (
        <View key={draft.draftId} style={[styles.card, draft.status === 'rejected' && styles.rejected]}>
          <Text style={styles.name}>{nameOf(draft)}</Text>
          <Text style={typography.secondary}>
            {[...(draft.subjectName ? [draft.subjectName] : []), plural(draft.cardCount, 'tarjeta', 'tarjetas')].join(' · ')}
          </Text>
          <Text style={typography.body}>{STATUS[draft.status](draft.reason)}</Text>
          <View style={styles.actions}>
            {draft.status === 'sent' ? null : (
              <Button3D
                label={draft.status === 'rejected' ? 'Corregir' : 'Continuar'}
                accessibilityLabel={`${draft.status === 'rejected' ? 'Corregir' : 'Continuar'} ${nameOf(draft)}`}
                size="secondary"
                onPress={() => onOpen(draft.draftId)}
                style={styles.action}
              />
            )}
            <Button3D
              label="Eliminar"
              accessibilityLabel={`Eliminar el borrador ${nameOf(draft)}`}
              size="secondary"
              tone="dark"
              onPress={() => setAsked(draft)}
              style={styles.action}
            />
          </View>
        </View>
      ))}
      <Sheet visible={asked !== null} title="¿Eliminar este borrador?" onClose={() => setAsked(null)}>
        <Text style={typography.body}>
          {asked?.status === 'sent'
            ? 'Puede que ya se haya publicado. Si después aparece en Míos, podrás eliminarlo desde su detalle.'
            : 'Se borra de este teléfono y no se puede recuperar.'}
        </Text>
        <Button3D label="Conservar borrador" onPress={() => setAsked(null)} />
        <Button3D
          label="Eliminar borrador"
          size="secondary"
          tone="dark"
          onPress={() => {
            if (asked) onDelete(asked.draftId);
            setAsked(null);
          }}
        />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 18,
    borderRadius: radius.field,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.inputBorder,
  },
  rejected: { borderStyle: 'solid', borderColor: colors.amber },
  name: { fontFamily: fonts.display, fontSize: 20, color: colors.textOnDark },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 },
  action: { flexGrow: 1 },
});
