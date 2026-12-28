import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** 68 px bar + 24 px gap + margin. */
export const TAB_BAR_SPACE = 120;

/** Room left under the content for the floating tab bar, which sits above the system bar of the phone. */
export const useTabBarSpace = () => TAB_BAR_SPACE + useSafeAreaInsets().bottom;
