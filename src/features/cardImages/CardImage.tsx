// Image of a card on a white card: in the review, the preview of a deck and the reading of the teacher.
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import type { Zone } from '../../services/api/decks';
import { colors, fonts, radius } from '../../theme';
import { useCardImage } from './useCardImage';
import type { CardPicture } from './zones';
import { ZonedImage } from './ZonedImage';

type Props = {
  picture: CardPicture;
  /** Shows what the zones cover. */
  revealed: boolean;
  onReady?: () => void;
  /** Goes on without this card when its image is missing. */
  onSkip?: () => void;
};

/** With a key: another image starts again. */
export const CardImage = ({ picture: { imageId, zones }, revealed, onReady, onSkip }: Props) => (
  <ServerImage key={imageId} imageId={imageId} onSkip={onSkip}>
    {(uri, onError) => <ZonedImage uri={uri} zones={zones} revealed={revealed} onReady={onReady} onError={onError} />}
  </ServerImage>
);

type ServerImageProps = Pick<Props, 'onSkip'> & { imageId: string; children: (uri: string, onError: () => void) => ReactNode };

/** Downloads it when it is not on the phone; says why when it cannot be shown. */
export function ServerImage({ imageId, onSkip, children }: ServerImageProps) {
  const { state, retry, fail } = useCardImage(imageId);
  if (state.status === 'ready') {
    return children(state.uri, fail);
  }
  if (state.status === 'loading') {
    return (
      <View style={styles.box}>
        <ActivityIndicator accessibilityLabel="Descargando la imagen" color={colors.textOnLight} />
        <Text style={styles.text}>Descargando la imagen…</Text>
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <Text accessibilityLiveRegion="polite" style={styles.text}>
        {state.message}
      </Text>
      <Button3D label="Reintentar" accessibilityLabel="Reintentar la descarga de la imagen" size="secondary" tone="dark" onPress={retry} />
      {onSkip ? <Button3D label="Dejarla para después" size="secondary" onPress={onSkip} /> : null}
    </View>
  );
}

/** What the zones cover, with the number each one has in the image. */
export function ZoneList({ zones }: { zones: Zone[] }) {
  return (
    <View style={styles.list}>
      {zones.map(({ text }, i) => (
        <View key={i} accessible accessibilityLabel={`Zona ${i + 1}: ${text}`} style={styles.row}>
          <Text style={styles.number}>{`${i + 1}.`}</Text>
          <Text style={styles.zone}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12, padding: 16, alignItems: 'center', borderRadius: radius.field, backgroundColor: '#EEF0F6' },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, textAlign: 'center', color: colors.textOnLight },
  list: { gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  number: { minWidth: 20, fontFamily: fonts.bodySemi, fontSize: 17, lineHeight: 26, color: colors.textSecondaryOnLight },
  zone: { flex: 1, fontFamily: fonts.body, fontSize: 17, lineHeight: 26, color: colors.textOnLight },
});
