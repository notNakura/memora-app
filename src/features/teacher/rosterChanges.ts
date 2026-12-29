// A student may be removed after the teacher went back: the screen that shows the roster is already in front.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useVisits } from '../shell/useVisits';

const listeners = new Set<() => void>();

export const rosterChanged = () => [...listeners].forEach((listener) => listener());

/** useVisits that also grows when a roster changes while this screen is in front; otherwise, coming back is enough. */
export function useRosterVisits() {
  const visits = useVisits();
  const [changes, setChanges] = useState(0);
  useFocusEffect(
    useCallback(() => {
      const listener = () => setChanges((n) => n + 1);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }, []),
  );
  return visits + changes;
}
