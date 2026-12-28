// What is on screen that the person should not be taken out of without asking: an assessment, and later the Reto de
// dominio. The screen says so while it lasts; whoever wants to open something else on its own looks here first.
import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';

/** Written by the screen: only it knows what happens to what is left half done. */
export type InProgress = { title: string; text: string; stay: string };

let current: InProgress | null = null;
const listeners = new Set<() => void>();
const change = (next: InProgress | null) => {
  current = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const inProgress = () => current;
export const useCurrentInProgress = () => useSyncExternalStore(subscribe, inProgress, inProgress);

/** `what`: null when there is nothing to protect; the same object while it does not change. Under another screen it does not count. */
export function useInProgress(what: InProgress | null) {
  useFocusEffect(
    useCallback(() => {
      if (!what) return;
      change(what);
      return () => {
        if (current === what) change(null);
      };
    }, [what]),
  );
}
