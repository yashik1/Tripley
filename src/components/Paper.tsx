/**
 * The warm dotted paper of the "postcards & stickers" look. Home and every
 * trip screen sit on it: the trip layout turns it on with PaperContext, and
 * Screen, ContentSheet and Card read it (src/components/ui.tsx, Backdrop.tsx).
 */
import { createContext, useContext } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';

/** Hides decoration from screen readers. */
export const decorative = { 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** Whether the screens below sit on paper (set by the trip layout, and by Screen for its content). */
export const PaperContext = createContext(false);
export const useOnPaper = () => useContext(PaperContext);

/** A faint dot grid, like notebook paper, filling its parent (or `style`). */
export function PaperDots({ color, id, style }: { color: string; id: string; style?: ViewStyle }) {
  return (
    <View style={style ?? StyleSheet.absoluteFill} pointerEvents="none" {...decorative}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} x="0" y="0" width="22" height="22" patternUnits="userSpaceOnUse">
            <Circle cx="11" cy="11" r="1.4" fill={color} />
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
