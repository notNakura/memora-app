// Asks before something that opens on its own (a reminder, an invitation link) takes the person out of what is in progress.
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Button3D } from '../../components/Button3D';
import { typography } from '../../theme';
import { Sheet } from '../academic/parts';
import { inProgress, useCurrentInProgress } from './inProgress';

/** `leaveFirst(open)` opens at once, or once the person agrees by touching `label`. The question goes on screen. */
export function useLeaveFirst(label: string): [leaveFirst: (open: () => void) => void, question: ReactNode] {
  const current = useCurrentInProgress();
  const [asked, setAsked] = useState<(() => void) | null>(null);
  const leaveFirst = useCallback((open: () => void) => {
    const what = inProgress();
    if (!what) return open();
    what.onAsk?.();
    setAsked(() => open);
  }, []);
  // It ended while it was asking, for example because the time ran out: there is nothing left to ask.
  useEffect(() => {
    if (!current) setAsked(null);
  }, [current]);

  if (!current || !asked) return [leaveFirst, null];
  const stay = () => setAsked(null);
  const leave = () => {
    stay();
    asked();
  };
  return [
    leaveFirst,
    <Sheet key="leave" visible title={current.title} onClose={stay}>
      <Text style={typography.body}>{current.text}</Text>
      <Button3D label={current.stay} onPress={stay} />
      <Button3D label={label} size="secondary" tone="dark" onPress={leave} />
    </Sheet>,
  ];
}
