// "Practicar ahora" of Detalle del mazo (18, CU-20): the whole deck or one of its units.
import { useState } from 'react';
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { Card3D } from '../../components/Card3D';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { plural } from '../teacher/texts';
import type { DeckContent, DeckStudy } from './deckDetail';

/** 'none': the cards without a unit. */
export type PracticeUnit = number | 'all' | 'none';

type Props = Pick<DeckStudy, 'lockedUnits'> & {
  units: DeckContent['units'];
  onPractice: (unit: PracticeUnit) => void;
  style?: StyleProp<ViewStyle>;
};

export function PracticeButton({ units, lockedUnits, onPractice, style }: Props) {
  const [choosing, setChoosing] = useState(false);
  const start = (unit: PracticeUnit) => {
    setChoosing(false);
    onPractice(unit);
  };
  const total = units.reduce((n, unit) => n + unit.cardCount, 0);
  return (
    <>
      <Button3D
        label="Practicar ahora"
        size="secondary"
        tone="dark"
        accessibilityHint="No cambia tus próximos repasos"
        // With a single unit there is nothing to choose.
        onPress={() => (units.length > 1 ? setChoosing(true) : start('all'))}
        style={style}
      />
      <Sheet visible={choosing} title="¿Qué quieres practicar?" onClose={() => setChoosing(false)}>
        <Text style={typography.body}>La práctica no cambia tus próximos repasos, tu racha ni tu progreso.</Text>
        <Choice title="Todo el mazo" cards={total} onPress={() => start('all')} />
        {units.map((unit) => (
          <Choice
            key={unit.unitId ?? 'none'}
            title={unit.unitId === null ? 'Sin unidad' : `${unit.number} · ${unit.name}`}
            cards={unit.cardCount}
            note={lockedUnits.some((l) => l.unitId === unit.unitId) ? 'Bloqueada en el repaso de hoy, pero puedes practicarla.' : undefined}
            onPress={() => start(unit.unitId ?? 'none')}
          />
        ))}
      </Sheet>
    </>
  );
}

type ChoiceProps = { title: string; cards: number; note?: string; onPress: () => void };

function Choice({ title, cards, note, onPress }: ChoiceProps) {
  const count = plural(cards, 'tarjeta', 'tarjetas');
  return (
    <Card3D
      tone="dark"
      contentStyle={styles.choice}
      accessibilityLabel={[title, count, ...(note ? [note] : [])].join('. ')}
      onPress={onPress}
    >
      <View style={styles.row}>
        <Text style={[typography.body, styles.title]}>{title}</Text>
        <Text style={typography.secondary}>{count}</Text>
      </View>
      {note ? <Text style={typography.secondary}>{note}</Text> : null}
    </Card3D>
  );
}

const styles = StyleSheet.create({
  choice: { minHeight: 52, justifyContent: 'center', gap: 2, paddingVertical: 10, paddingHorizontal: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 2 },
  title: { flexGrow: 1, flexShrink: 1 },
});
