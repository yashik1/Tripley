/**
 * The warm paper of the "postcards & stickers" look, with a faint wallpaper
 * of friends setting off somewhere. Home and every trip screen sit on it: the
 * trip layout turns it on with PaperContext, and Screen, ContentSheet and Card
 * read it (src/components/ui.tsx, Backdrop.tsx).
 */
import { createContext, useContext } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';

import { DOODLE_TILE, DOODLES, doodleTransform } from './travel-doodles';

/** Hides decoration from screen readers. */
export const decorative = { 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** Whether the screens below sit on paper (set by the trip layout, and by Screen for its content). */
export const PaperContext = createContext(false);
export const useOnPaper = () => useContext(PaperContext);

const STROKE = 1.6;

/** A faint wallpaper of travel doodles (src/components/travel-doodles.ts), filling its parent (or `style`). */
export function PaperDoodles({ color, id, style }: { color: string; id: string; style?: ViewStyle }) {
  return (
    <View style={style ?? StyleSheet.absoluteFill} pointerEvents="none" {...decorative}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} x="0" y="0" width={DOODLE_TILE} height={DOODLE_TILE} patternUnits="userSpaceOnUse">
            {DOODLES.map((d, i) => {
              // Lines stay the same width whatever the drawing's scale.
              const width = STROKE / (d.scale ?? 1);
              const line = { stroke: color, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
              return (
                <G key={i} transform={doodleTransform(d)}>
                  {d.paths?.map((p) => <Path key={p} d={p} {...line} />)}
                  {d.circles?.map(([cx, cy, r]) => <Circle key={`${cx},${cy},${r}`} cx={cx} cy={cy} r={r} {...line} />)}
                  {d.dotted?.map((p) => <Path key={p} d={p} {...line} strokeWidth={width * 1.4} strokeDasharray={[0.1, 5 / (d.scale ?? 1)]} />)}
                </G>
              );
            })}
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
