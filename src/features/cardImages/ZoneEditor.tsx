// Marks the zones of a photo: they are dragged with a finger or moved with buttons, which also serve a screen reader and
// whoever cannot drag (WCAG 2.5.7).
import { useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { tapFeedback } from '../../components/feedback';
import { TextField } from '../../components/form/TextField';
import type { Zone } from '../../services/api/decks';
import { colors, fonts, radius, typography } from '../../theme';
import { ImageFrame, MarkedZone, zoneBox } from './ZonedImage';
import { moved, placeOf, resized } from './zones';

/** What each touch of a button moves, in proportion to the image. */
const STEP = 0.02;
const HANDLE = 44;
const MOVES = [
  { label: 'Izquierda', spoken: 'Mover a la izquierda', by: [-STEP, 0] },
  { label: 'Derecha', spoken: 'Mover a la derecha', by: [STEP, 0] },
  { label: 'Arriba', spoken: 'Mover hacia arriba', by: [0, -STEP] },
  { label: 'Abajo', spoken: 'Mover hacia abajo', by: [0, STEP] },
] as const;
const SIZES = [
  { label: 'Más ancha', spoken: 'Hacer más ancha', by: [STEP, 0] },
  { label: 'Menos ancha', spoken: 'Hacer menos ancha', by: [-STEP, 0] },
  { label: 'Más alta', spoken: 'Hacer más alta', by: [0, STEP] },
  { label: 'Menos alta', spoken: 'Hacer menos alta', by: [0, -STEP] },
] as const;

type Size = { width: number; height: number };
type Props = {
  uri: string;
  zones: Zone[];
  /** Place in `zones` of the one being changed. */
  selected: number;
  maxText: number;
  onSelect: (index: number) => void;
  onChange: (zones: Zone[]) => void;
  /** The screen must not scroll meanwhile. */
  onDragging: (dragging: boolean) => void;
  onError: () => void;
};

export function ZoneEditor({ uri, zones, selected, maxText, onSelect, onChange, onDragging, onError }: Props) {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const replace = (index: number, zone: Zone) => onChange(zones.map((z, i) => (i === index ? zone : z)));
  const zone = zones[selected] as Zone | undefined;
  const drag = { size, onDragging };
  return (
    <>
      <ImageFrame
        uri={uri}
        label={`Tu foto, con ${zones.length === 1 ? '1 zona marcada' : `${zones.length} zonas marcadas`}`}
        onError={onError}
        onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      >
        {zones.map((z, i) => (
          <MarkedZone key={i} zone={z} number={i + 1} selected={i === selected} />
        ))}
        {zones.map((z, i) => (
          <Draggable key={i} {...drag} zone={z} style={zoneBox(z)} change={moved} onStart={() => onSelect(i)} onChange={(next) => replace(i, next)} />
        ))}
        {zone ? (
          <Draggable key={`corner-${selected}`} {...drag} zone={zone} style={[styles.handle, cornerOf(zone, size)]} change={resized} onChange={(next) => replace(selected, next)}>
            <View style={styles.dot} />
          </Draggable>
        ) : null}
      </ImageFrame>
      {zones.length > 1 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel="Zona que quieres cambiar" style={styles.row}>
          {zones.map((z, i) => (
            <Pressable
              key={i}
              accessibilityRole="radio"
              accessibilityState={{ checked: i === selected }}
              accessibilityLabel={`Zona ${i + 1}: ${z.text.trim() || 'sin texto'}`}
              onPressIn={tapFeedback}
              onPress={() => onSelect(i)}
              style={[styles.chip, i === selected && styles.chipOn]}
            >
              <Text numberOfLines={1} style={[styles.chipText, i === selected && styles.chipTextOn]}>{`${i + 1} · ${z.text.trim() || 'Sin texto'}`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {zone ? (
        <View style={styles.panel}>
          <TextField
            label={`Qué hay en la zona ${selected + 1}`}
            value={zone.text}
            maxLength={maxText}
            onChangeText={(text) => replace(selected, { ...zone, text })}
          />
          <Text accessibilityLiveRegion="polite" style={typography.secondary}>
            {placeOf(zone)}
          </Text>
          <Steps title="Mover" number={selected + 1} steps={MOVES} onStep={(dx, dy) => replace(selected, moved(zone, dx, dy))} />
          <Steps title="Tamaño" number={selected + 1} steps={SIZES} onStep={(dx, dy) => replace(selected, resized(zone, dx, dy))} />
          <Button3D
            label={`Quitar la zona ${selected + 1}`}
            size="secondary"
            tone="dark"
            onPress={() => {
              onChange(zones.filter((_, i) => i !== selected));
              onSelect(Math.max(0, selected - 1));
            }}
          />
        </View>
      ) : null}
    </>
  );
}

type Step = { label: string; spoken: string; by: readonly [number, number] };
function Steps({ title, number, steps, onStep }: { title: string; number: number; steps: readonly Step[]; onStep: (dx: number, dy: number) => void }) {
  return (
    <View style={styles.steps}>
      <Text accessibilityRole="header" style={typography.label}>
        {title}
      </Text>
      <View style={styles.row}>
        {steps.map(({ label, spoken, by }) => (
          <Button3D key={label} label={label} accessibilityLabel={`${spoken} la zona ${number}`} size="secondary" tone="dark" onPress={() => onStep(...by)} />
        ))}
      </View>
    </View>
  );
}

/** Next to the corner of the zone, so a small one can still be dragged, and never out of the image: there Android does not feel it. */
function cornerOf({ x, y, width, height }: Zone, size: Size) {
  const at = (corner: number, side: number) => Math.max(0, Math.min(corner * side - 12, side - HANDLE));
  return { left: at(x + width, size.width), top: at(y + height, size.height) };
}

type DraggableProps = {
  zone: Zone;
  size: Size;
  /** Of the zone as it was when the finger touched it. */
  change: (zone: Zone, dx: number, dy: number) => Zone;
  onStart?: () => void;
  onChange: (zone: Zone) => void;
  onDragging: (dragging: boolean) => void;
  style: React.ComponentProps<typeof View>['style'];
  children?: React.ReactNode;
};

function Draggable({ style, children, ...props }: DraggableProps) {
  const latest = useRef(props);
  latest.current = props;
  const [responder] = useState(() => {
    let start: Zone;
    const end = () => latest.current.onDragging(false);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // The scroll does not take the finger back.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start = latest.current.zone;
        latest.current.onDragging(true);
        latest.current.onStart?.();
      },
      onPanResponderMove: (_, { dx, dy }) => {
        const { size, change, onChange } = latest.current;
        if (size.width > 0 && size.height > 0) onChange(change(start, dx / size.width, dy / size.height));
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  });
  return (
    <View {...responder.panHandlers} style={style}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, padding: 2 },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 3, borderColor: colors.textOnLight, backgroundColor: colors.amber },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.surfaceEdge, backgroundColor: colors.surface },
  chipOn: { borderColor: colors.white, backgroundColor: colors.white },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.textOnDark },
  chipTextOn: { color: colors.textOnLight },
  panel: { gap: 14 },
  steps: { gap: 8 },
});
