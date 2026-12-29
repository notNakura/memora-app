// How an action ended, good or bad, next to the button that caused it: it is brought into view and said aloud, so nobody
// has to look for it at the top or at the end of a long screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, View } from 'react-native';
import { Notice } from './Notice';
import { useRevealed } from './Reveal';

/** `at`: the place of the screen where it is read. */
export type Result = { at: string; tone: 'info' | 'error'; message: string; id: number };

/** Keeps the last result of a screen: a new action takes the place of the one before. */
export function useResult() {
  const [result, setResult] = useState<Result | null>(null);
  const last = useRef(0);
  const show = useCallback(
    (at: string, message: string, tone: Result['tone'] = 'info') => setResult({ at, message, tone, id: ++last.current }),
    [],
  );
  const clear = useCallback(() => setResult(null), []);
  return { result, show, clear };
}

/** Nothing when the last result is of another place. */
export const Outcome = ({ result, at }: { result: Result | null; at: string }) =>
  result?.at === at ? <Shown key={result.id} {...result} /> : null;

function Shown({ message, tone }: Result) {
  const revealed = useRevealed();
  // iOS has no live regions.
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <View {...revealed} accessibilityLiveRegion={tone === 'info' ? 'polite' : undefined}>
      <Notice tone={tone} message={message} />
    </View>
  );
}
