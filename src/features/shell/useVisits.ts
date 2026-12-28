// The tabs stay mounted, and so do the screens under another one: what they show was loaded the first time.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Grows each time the person is back on this screen, where what others changed may be old. */
export function useVisits() {
  const [visits, setVisits] = useState(0);
  const left = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (left.current) setVisits((n) => n + 1);
      return () => {
        left.current = true;
      };
    }, []),
  );
  return visits;
}

/** Calls `refresh` when the person comes back, but not the first time. `visits`: from useVisits, in the route. */
export function useOnReturn(visits: number, refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (visits > 0) latest.current();
  }, [visits]);
}
