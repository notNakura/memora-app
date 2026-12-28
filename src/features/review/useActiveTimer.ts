// Measures how long the student takes with a card. The time with the application in the background does not count.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

export function useActiveTimer() {
  const elapsed = useRef(0);
  const since = useRef<number | null>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        since.current ??= Date.now();
      } else if (since.current !== null) {
        elapsed.current += Date.now() - since.current;
        since.current = null;
      }
    });
    return () => subscription.remove();
  }, []);

  const restart = useCallback(() => {
    elapsed.current = 0;
    const state = AppState.currentState;
    since.current = state === 'background' || state === 'inactive' ? null : Date.now();
  }, []);

  const read = useCallback(
    () => Math.max(0, elapsed.current + (since.current === null ? 0 : Date.now() - since.current)),
    [],
  );

  return { restart, read };
}
