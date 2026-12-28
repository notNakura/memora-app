// End of a free practice: how it went and the same cards again. Also the message when there is nothing to practice.
import { StyleSheet, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { Rating } from '../../services/review';
import { SessionEnd } from '../review/SummaryView';

/** `ratings`: one per practiced card. `withoutImage`: cards left because their image was missing. */
type Props = { ratings: Rating[]; withoutImage: number; onAgain: () => void; onExit: () => void };

export function PracticeEnd({ ratings, withoutImage, onAgain, onExit }: Props) {
  const total = ratings.length;
  if (total === 0 && withoutImage > 0) {
    return (
      <SessionEnd
        finished={false}
        title={withoutImage === 1 ? 'Falta una imagen' : 'Faltan las imágenes'}
        text="Conéctate a internet para descargar lo que falta y vuelve a intentarlo."
        stats={[]}
      >
        <View style={styles.actions}>
          <Button3D label="Intentar de nuevo" tone="dark" onPress={onAgain} />
          <Button3D label="Volver" onPress={onExit} />
        </View>
      </SessionEnd>
    );
  }
  if (total === 0) {
    return (
      <SessionEnd
        finished={false}
        title="No hay tarjetas para practicar"
        text="Puede que su autor las haya quitado, que ya no estudies este mazo o que la institución esté suspendida."
        stats={[]}
      >
        <Button3D label="Volver" onPress={onExit} />
      </SessionEnd>
    );
  }
  const failed = ratings.filter((rating) => rating === 1).length;
  const recalled = total - failed;
  const left =
    withoutImage === 0 ? '' : withoutImage === 1 ? ' Una tarjeta quedó sin practicar porque falta su imagen.' : ` ${withoutImage} tarjetas quedaron sin practicar porque faltan sus imágenes.`;
  return (
    <SessionEnd
      finished
      title="¡Práctica terminada!"
      text={`Tus próximos repasos siguen igual.${left}`}
      stats={[
        { value: total, label: total === 1 ? 'practicada' : 'practicadas' },
        { value: recalled, label: recalled === 1 ? 'recordada' : 'recordadas' },
        { value: failed, label: 'con Otra vez' },
      ]}
    >
      <View style={styles.actions}>
        <Button3D label="Practicar otra vez" tone="dark" onPress={onAgain} />
        <Button3D label="Listo" onPress={onExit} />
      </View>
    </SessionEnd>
  );
}

const styles = StyleSheet.create({ actions: { gap: 12 } });
