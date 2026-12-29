// A ScrollView whose content can ask to be seen: a question or a result that appears above or below what the person is
// looking at would otherwise go unnoticed.
import { createContext, useCallback, useContext, useRef, type ReactNode } from 'react';
import {
  ScrollView,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ScrollViewProps,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

const MARGIN = 16;
const RevealContext = createContext<((node: ViewInstance) => void) | null>(null);

type Props = ScrollViewProps & {
  /** Height at the bottom covered by the floating tab bar. */
  covered?: number;
};

export function RevealScrollView({ covered = 0, children, ...props }: Props) {
  const reduceMotion = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const reveal = useCallback(
    (node: ViewInstance) => {
      scroll.current?.measureInWindow((_x, top, _width, height) =>
        node.measureInWindow((_nodeX, y, _nodeWidth, nodeHeight) => {
          const fromTop = y - MARGIN - top;
          const pastBottom = y + nodeHeight + MARGIN - (top + height - covered);
          // Taller than the screen: its beginning is what has to be seen.
          const move = fromTop < 0 ? fromTop : Math.min(Math.max(pastBottom, 0), fromTop);
          if (move !== 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current + move), animated: !reduceMotion });
        }),
      );
    },
    [covered, reduceMotion],
  );
  return (
    <RevealContext.Provider value={reveal}>
      <ScrollView
        {...props}
        ref={scroll}
        scrollEventThrottle={16}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
      >
        {children}
      </ScrollView>
    </RevealContext.Provider>
  );
}

/** Props for the View that has to be seen when it appears. */
export function useRevealed() {
  const reveal = useContext(RevealContext);
  const node = useRef<ViewInstance>(null);
  const done = useRef(false);
  const onLayout = (_event: LayoutChangeEvent) => {
    if (done.current || !node.current) return;
    done.current = true;
    reveal?.(node.current);
  };
  return { ref: node, onLayout };
}

/** A form that opens on a long screen: brought into view when it appears. */
export function Revealed({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View {...useRevealed()} style={style}>
      {children}
    </View>
  );
}
