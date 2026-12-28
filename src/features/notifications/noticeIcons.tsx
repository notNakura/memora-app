// Icons of Avisos (7), copied from design/pantallas_html/07; the bell is drawn in the same style, because no design has
// the way in. Decorative: the card or the button carries the text.
import Svg, { Path } from 'react-native-svg';

const icon = (path: string) =>
  function NoticeIcon({ color, size = 20 }: { color: string; size?: number }) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <Path d={path} />
      </Svg>
    );
  };

export const BellIcon = icon('M6 16v-5a6 6 0 0 1 12 0v5l2 2.5H4L6 16M10 21.5h4');
export const CheckIcon = icon('M5 12l4 4 10-10');
export const ShieldIcon = icon('M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z');
export const ChartIcon = icon('M4 19h16M7 15l3-4 3 2 4-6');
