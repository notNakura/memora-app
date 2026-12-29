// On a form with its button fixed below the scroll, keeps in sight the field being written when the keyboard takes part of
// the screen, and brings into view what the person must read after touching the button.
import { useRef, type RefObject } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance, ViewInstance } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

type Target = RefObject<ViewInstance | null>;

/** Air above what is brought into view. */
const MARGIN = 12;

export function useKeepInView() {
  const reduceMotion = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  /** The view that holds everything inside the scroll: positions are measured from it. */
  const content = useRef<ViewInstance>(null);
  const visible = useRef({ top: 0, height: 0 });
  const writing = useRef<Target | null>(null);

  const reveal = (target: Target) => {
    if (!content.current) return;
    target.current?.measureLayout(content.current, (_x, y, _width, height) => {
      const { top, height: room } = visible.current;
      if (y >= top && y + height <= top + room) return;
      scroll.current?.scrollTo({ y: Math.max(0, y - MARGIN), animated: !reduceMotion });
    });
  };

  return {
    content,
    reveal,
    /** For the ScrollView. Its height changes when the keyboard opens and closes. */
    scrollProps: {
      ref: scroll,
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        visible.current.top = e.nativeEvent.contentOffset.y;
      },
      onLayout: (e: LayoutChangeEvent) => {
        visible.current.height = e.nativeEvent.layout.height;
        if (writing.current) reveal(writing.current);
      },
    },
    /** For the field inside `target`. */
    fieldProps: (target: Target) => ({
      onFocus: () => {
        writing.current = target;
        reveal(target);
      },
      onBlur: () => {
        writing.current = null;
      },
    }),
  };
}
