// An image with its zones over it, covered or marked. Each zone has a number, the same one of its text in ZoneList, so it
// is not told apart only by its color.
import { useState } from 'react';
import { ActivityIndicator, Image, type ImageLoadEvent, StyleSheet, Text, View } from 'react-native';
import type { Zone } from '../../services/api/decks';
import { colors, fonts } from '../../theme';
import { pictureLabel } from './zones';

/** So a tall photo leaves room for the question and the buttons. */
const MAX_HEIGHT = 460;
/** Width over height of the images already seen: the answer opens at once with the size of the question. */
const ratios = new Map<string, number>();

export const zoneBox = ({ x, y, width, height }: Omit<Zone, 'text'>) =>
  ({ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }) as const;

type Props = {
  uri: string;
  zones: Zone[];
  revealed: boolean;
  /** The person can see it. */
  onReady?: () => void;
  onError: () => void;
};

export function ZonedImage({ uri, zones, revealed, onReady, onError }: Props) {
  const [ratio, setRatio] = useState(ratios.get(uri) ?? null);
  // The measures as it is seen, already turned.
  const measured = (width: number, height: number) => {
    if (!(width > 0 && height > 0)) return onError();
    ratios.set(uri, width / height);
    setRatio(width / height);
    onReady?.();
  };
  const loaded = ({ nativeEvent }: ImageLoadEvent) => {
    const source = nativeEvent.source as ImageLoadEvent['nativeEvent']['source'] | undefined;
    if (source) measured(source.width, source.height);
    // The browser does not send them.
    else Image.getSize(uri, measured, onError);
  };
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={pictureLabel(zones.length, revealed)}
      style={[styles.frame, { aspectRatio: ratio ?? 4 / 3, maxWidth: MAX_HEIGHT * (ratio ?? 4 / 3) }]}
    >
      {/* Not seen until its size is known: without it the zones cannot be covered. */}
      <Image source={{ uri }} resizeMode="stretch" onLoad={loaded} onError={onError} style={[styles.image, ratio === null && styles.hidden]} />
      {ratio === null ? <ActivityIndicator color={colors.textOnLight} style={styles.image} /> : null}
      {ratio === null
        ? null
        : zones.map((zone, i) => (
            <View key={i} style={[zoneBox(zone), revealed ? styles.marked : styles.covered]}>
              {revealed ? <View style={styles.markedInside} /> : null}
              <View style={revealed ? styles.tag : styles.center}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.number, revealed && styles.tagNumber]}>
                  {i + 1}
                </Text>
              </View>
            </View>
          ))}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', alignSelf: 'center', backgroundColor: '#EEF0F6' },
  image: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  hidden: { opacity: 0 },
  covered: { borderWidth: 2, borderColor: colors.textOnLight, borderRadius: 4, backgroundColor: colors.amber },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  // Dark and light lines together are seen over any photo.
  marked: { borderWidth: 2, borderColor: colors.textOnLight, borderRadius: 4 },
  markedInside: { flex: 1, borderWidth: 2, borderColor: colors.amber, borderRadius: 2 },
  tag: { position: 'absolute', left: -2, bottom: '100%', minWidth: 20, paddingHorizontal: 5, alignItems: 'center', borderRadius: 4, backgroundColor: colors.textOnLight },
  number: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 18, color: colors.textOnLight },
  tagNumber: { color: colors.white },
});
