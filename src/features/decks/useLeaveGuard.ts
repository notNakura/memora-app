// Leaving a form with unsaved changes asks first: "Volver", the Android button, the iOS gesture and links all pass by here.
import { useNavigation, usePreventRemove } from 'expo-router';
import { useEffect, useState } from 'react';

type Leave = () => void;

export function useLeaveGuard(unsaved: boolean) {
  const navigation = useNavigation();
  /** What the person was doing when they were asked. */
  const [asked, setAsked] = useState<Leave | null>(null);
  const [leaving, setLeaving] = useState<Leave | null>(null);
  usePreventRemove(unsaved && !leaving, ({ data }) => setAsked(() => () => navigation.dispatch(data.action)));
  // After the render that stops preventing it.
  useEffect(() => leaving?.(), [leaving]);
  return {
    asking: asked !== null,
    stay: () => setAsked(null),
    /** Leaves without asking: the changes are saved or the person gave them up. */
    leave: (go: Leave | null = asked) => {
      setAsked(null);
      setLeaving(() => go);
    },
  };
}
