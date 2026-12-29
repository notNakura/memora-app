// "Copiar código" of the codes given to other people. The button says by itself that it was copied, also aloud.
import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { copyText } from '../services/clipboard';

const COPIED = 'Copiado';

/** Props for the button that copies `text`; `what`: "el código de la institución". */
export function useCopy(text: string, what: string) {
  const [copied, setCopied] = useState<string | null>(null);
  // A new code has not been copied yet.
  const isCopied = copied === text;
  return {
    label: isCopied ? COPIED : 'Copiar código',
    accessibilityLabel: isCopied ? `${COPIED} ${what}` : `Copiar ${what}`,
    onPress: () => {
      copyText(text);
      setCopied(text);
      AccessibilityInfo.announceForAccessibility(`${COPIED} ${what}`);
    },
  };
}
