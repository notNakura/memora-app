// Copies a text so it can be pasted in another application. React Native still brings this, marked as old; the module
// that replaces it (expo-clipboard) would be a new dependency.
import { Clipboard } from 'react-native';

export const copyText = (text: string): void => Clipboard.setString(text);
