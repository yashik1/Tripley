/**
 * The "postcards & stickers" look (the landing page and home): warm paper
 * with a dot pattern, three illustrated destination scenes, a collage of
 * trip postcards, and the pieces both pages share: stickers, a stamp, small
 * photo prints and a wavy underline. The art is decoration, hidden from
 * screen readers (the text beside it says the same thing).
 */
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Line, LinearGradient, Path, Pattern, Polygon, Rect, Stop } from 'react-native-svg';

import { FONT } from '@/fonts';
import { crewColours, PRINT, STICKERS, type Sticker as StickerColours } from '@/lib/postcard-colours';
import { useTheme } from '@/theme';
import { Text } from './ui';

const hidden = { 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** A faint dot grid, like notebook paper, filling its parent. */
export function PaperDots({ color, id }: { color: string; id: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...hidden}>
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

// ------------------------------------------------------------------ scenes
// Each scene is drawn on a 400 × 260 canvas and fills its box (cropping the
// edges if the box is a different shape). `id` keeps gradient ids unique.

function SceneSvg({ children }: { children: ReactNode }) {
  return (
    <View style={StyleSheet.absoluteFill} {...hidden}>
      <Svg width="100%" height="100%" viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice">
        {children}
      </Svg>
    </View>
  );
}

const HOUSES = ['#F7C9B6', '#FBE7A6', '#BFDDF2', '#F4B9A0', '#FFFFFF', '#CFE8C8', '#F9D3E0'];

/** Lisbon: pastel houses with terracotta roofs and a yellow tram. */
export function SceneLisbon({ id }: { id: string }) {
  return (
    <SceneSvg>
      <Defs>
        <LinearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE3B8" />
          <Stop offset="1" stopColor="#FFB894" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="400" height="260" fill={`url(#${id}-sky)`} />
      <Circle cx="320" cy="58" r="28" fill="#FFF4D6" />
      <Path d="M0 150 L70 128 L140 138 L210 112 L280 128 L340 106 L400 118 V260 H0Z" fill="#F2DCC2" />
      {Array.from({ length: 8 }, (_, i) => {
        const x = i * 52 - 6;
        const h = 74 + ((i * 37) % 40);
        const y = 236 - h;
        return [
          <Rect key={`w${i}`} x={x} y={y} width="50" height={h} fill={HOUSES[i % HOUSES.length]} />,
          <Polygon key={`r${i}`} points={`${x - 4},${y} ${x + 25},${y - 18} ${x + 54},${y}`} fill="#C8553D" />,
          <Rect key={`a${i}`} x={x + 9} y={y + 14} width="11" height="15" rx="2" fill="#6F9BC1" />,
          <Rect key={`b${i}`} x={x + 29} y={y + 14} width="11" height="15" rx="2" fill="#6F9BC1" />,
        ];
      })}
      <Line x1="0" y1="162" x2="400" y2="154" stroke="#5B4D47" strokeWidth="2" />
      <Rect x="0" y="236" width="400" height="24" fill="#857469" />
      <Line x1="198" y1="174" x2="214" y2="158" stroke="#3B302B" strokeWidth="3" />
      <Rect x="118" y="174" width="160" height="58" rx="12" fill="#F7C043" />
      <Rect x="118" y="212" width="160" height="9" fill="#FFFFFF" />
      {Array.from({ length: 5 }, (_, i) => <Rect key={`t${i}`} x={130 + i * 29} y="184" width="22" height="22" rx="4" fill="#FFF7E2" />)}
      <Circle cx="150" cy="234" r="7" fill="#3B302B" />
      <Circle cx="246" cy="234" r="7" fill="#3B302B" />
    </SceneSvg>
  );
}

/** Kyoto: a pagoda, pink hills and cherry blossom. */
export function SceneKyoto({ id }: { id: string }) {
  const cx = 268;
  return (
    <SceneSvg>
      <Defs>
        <LinearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE6EC" />
          <Stop offset="1" stopColor="#FFC3A8" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="400" height="260" fill={`url(#${id}-sky)`} />
      <Circle cx="300" cy="96" r="44" fill="#FF8F6B" opacity={0.85} />
      <Path d="M0 190 L80 140 L150 175 L230 120 L320 168 L400 132 V260 H0Z" fill="#F1A7B0" />
      <Path d="M0 214 L110 170 L200 206 L300 172 L400 200 V260 H0Z" fill="#D9879A" />
      <Line x1={cx} y1="44" x2={cx} y2="82" stroke="#6E2633" strokeWidth="4" />
      {Array.from({ length: 4 }, (_, i) => {
        const w = 118 - i * 22;
        const y0 = 238 - i * 40;
        return [
          <Rect key={`b${i}`} x={cx - w / 2 + 12} y={y0 - 28} width={w - 24} height="28" fill="#B8484E" />,
          <Polygon key={`r${i}`} points={`${cx - w / 2 - 16},${y0 - 28} ${cx + w / 2 + 16},${y0 - 28} ${cx + w / 2 - 2},${y0 - 42} ${cx - w / 2 + 2},${y0 - 42}`} fill="#6E2633" />,
        ];
      })}
      <Path d="M74 236 C 80 190, 70 160, 86 120" stroke="#6E3B45" strokeWidth="9" fill="none" />
      {[[60, 90, 34], [100, 70, 30], [30, 130, 28], [110, 118, 26], [70, 140, 24], [140, 90, 20]].map(([x, y, r], i) => (
        <Circle key={`c${i}`} cx={x} cy={y} r={r} fill={i % 2 ? '#FFC2D1' : '#FF9FB8'} />
      ))}
      <Rect x="0" y="236" width="400" height="24" fill="#8A4B55" />
    </SceneSvg>
  );
}

const CLIFF_HOUSES = ['#FFE08A', '#FF9F87', '#9ED8F0', '#FFFFFF', '#F9C6D6', '#FFD1A1'];
const CLIFF_SPOTS = [[318, 96], [350, 92], [300, 124], [336, 122], [370, 120], [282, 154], [318, 152], [354, 150], [270, 184], [306, 182], [342, 180], [378, 178]];

/** The Amalfi Coast: a sea, a sailing boat, lemons and a cliff of houses. */
export function SceneAmalfi({ id }: { id: string }) {
  return (
    <SceneSvg>
      <Defs>
        <LinearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#B8E4FF" />
          <Stop offset="1" stopColor="#EAF7FF" />
        </LinearGradient>
        <LinearGradient id={`${id}-sea`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#36A9E0" />
          <Stop offset="1" stopColor="#1B6FAE" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="400" height="260" fill={`url(#${id}-sky)`} />
      <Circle cx="190" cy="62" r="26" fill="#FFD36B" />
      <Rect x="0" y="150" width="400" height="110" fill={`url(#${id}-sea)`} />
      <Path d="M400 60 L330 84 L292 120 L262 170 L246 214 L236 260 H400Z" fill="#E7C79A" />
      {CLIFF_SPOTS.map(([x, y], i) => [
        <Rect key={`h${i}`} x={x} y={y} width="30" height="26" fill={CLIFF_HOUSES[i % CLIFF_HOUSES.length]} />,
        <Rect key={`w${i}`} x={x + 11} y={y + 9} width="8" height="10" fill="#5C7FA3" />,
      ])}
      <Line x1="40" y1="190" x2="70" y2="190" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity={0.7} />
      <Line x1="120" y1="222" x2="152" y2="222" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity={0.7} />
      <Line x1="60" y1="240" x2="84" y2="240" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity={0.7} />
      <Path d="M110 200 L170 200 L160 212 L120 212Z" fill="#FFFFFF" />
      <Polygon points="140,156 140,198 168,198" fill="#FF7A66" />
      <Line x1="140" y1="156" x2="140" y2="200" stroke="#3B302B" strokeWidth="2" />
      <Ellipse cx="34" cy="18" rx="46" ry="26" fill="#4C9A47" />
      <Ellipse cx="92" cy="6" rx="34" ry="18" fill="#5FAF55" />
      <Ellipse cx="30" cy="46" rx="11" ry="14" fill="#FFD84D" />
      <Ellipse cx="66" cy="38" rx="10" ry="13" fill="#FFE066" />
      <Ellipse cx="102" cy="26" rx="9" ry="12" fill="#FFD84D" />
    </SceneSvg>
  );
}

// ------------------------------------------------------------------ collage
// Laid out on a 600 × 560 board and scaled to the width it's given.

const BOARD = { w: 600, h: 560 };
const lift = '0px 16px 36px rgba(80,50,20,0.18)';
const stickerShadow = '0px 8px 22px rgba(14,19,24,0.16)';

function Print({ k, x, y, w, rotate, caption, children }: { k: number; x: number; y: number; w: number; rotate: number; caption: string; children: ReactNode }) {
  return (
    <View style={{ position: 'absolute', left: x * k, top: y * k, width: w * k, padding: 12 * k, paddingBottom: 14 * k, borderRadius: 10 * k, backgroundColor: PRINT.bg, boxShadow: lift, transform: [{ rotate: `${rotate}deg` }] }}>
      <View style={{ height: (w - 24) * 0.7 * k, borderRadius: 4, overflow: 'hidden' }}>{children}</View>
      <Text style={{ fontFamily: FONT.sans, fontWeight: '600', fontSize: Math.max(11, 17 * k), color: PRINT.caption, marginTop: 10 * k }} numberOfLines={1}>{caption}</Text>
    </View>
  );
}

function Sticker({ k, x, y, rotate, bg, children }: { k: number; x: number; y: number; rotate: number; bg: string; children: ReactNode }) {
  return (
    <View style={{ position: 'absolute', left: x * k, top: y * k, flexDirection: 'row', alignItems: 'center', gap: 8 * k, paddingHorizontal: 16 * k, paddingVertical: 10 * k, borderRadius: 999, backgroundColor: bg, boxShadow: stickerShadow, transform: [{ rotate: `${rotate}deg` }] }}>
      {children}
    </View>
  );
}

/** Three trip postcards with stickers: the crew, a countdown, a split bill and a stamp. */
export function PostcardCollage({ width, testID = 'postcards' }: { width: number; testID?: string }) {
  const t = useTheme();
  const k = width / BOARD.w;
  const fs = (n: number) => Math.max(11, Math.round(n * k));
  const label = (color: string, size = 16) => ({ fontFamily: FONT.sans, fontWeight: '600' as const, fontSize: fs(size), color });
  const stamp = t.coralText;
  return (
    <View style={{ width, height: BOARD.h * k }} testID={testID} {...hidden}>
      <Print k={k} x={322} y={0} w={264} rotate={6} caption="Kyoto, someday?"><SceneKyoto id="pc-kyoto" /></Print>
      <Print k={k} x={250} y={268} w={300} rotate={-4} caption="Amalfi road trip"><SceneAmalfi id="pc-amalfi" /></Print>
      <Print k={k} x={12} y={92} w={318} rotate={-7} caption="Lisbon with the crew"><SceneLisbon id="pc-lisbon" /></Print>

      <Sticker k={k} x={0} y={22} rotate={-3} bg={t.surface}>
        <View style={{ flexDirection: 'row' }}>
          {crewColours(t).map(([letter, { bg, fg }], i) => (
            <View key={letter} style={{ width: 32 * k, height: 32 * k, borderRadius: 16 * k, marginLeft: i ? -10 * k : 0, backgroundColor: bg, borderWidth: 2, borderColor: t.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: FONT.sans, fontWeight: '700', fontSize: fs(14), color: fg }}>{letter}</Text>
            </View>
          ))}
        </View>
        <Text style={label(t.text)}>Ana, Sam +2 are in</Text>
      </Sticker>
      <Sticker k={k} x={392} y={250} rotate={8} bg={STICKERS.sunshine.bg}>
        <Text style={label(STICKERS.sunshine.fg, 18)}>12 sleeps to go!</Text>
      </Sticker>
      <Sticker k={k} x={30} y={440} rotate={-4} bg={STICKERS.sky.bg}>
        <Text style={label(STICKERS.sky.fg)}>€84 split 4 ways</Text>
      </Sticker>
      <View style={{ position: 'absolute', left: 470 * k, top: 466 * k, width: 112 * k, height: 84 * k, borderRadius: 8, borderWidth: 3, borderStyle: 'dashed', borderColor: stamp, backgroundColor: t.coralSoft, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '10deg' }] }}>
        <Text style={label(stamp, 15)}>LISBON</Text>
        <Text style={{ ...label(stamp, 13), fontWeight: '500' }}>MAY 1 – 5</Text>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ shared pieces

/**
 * A hand-drawn coral squiggle under a word: a wavy underline on the web, a
 * plain one on phones (they don't draw wavy lines).
 */
export function squiggle(color: string, offset: number, thickness = 4): TextStyle {
  return (Platform.OS === 'web'
    ? { textDecorationLine: 'underline', textDecorationStyle: 'wavy', textDecorationColor: color, textDecorationThickness: `${thickness}px`, textUnderlineOffset: `${offset}px` }
    : { textDecorationLine: 'underline', textDecorationColor: color }) as unknown as TextStyle;
}

/** A small tilted sticker with a word or two on it (a trip's status, a step). */
export function StickerChip({ label, colours, tilt = -3, size = 13, testID }: { label: string; colours: StickerColours; tilt?: number; size?: number; testID?: string }) {
  return (
    <View testID={testID} style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: colours.bg, boxShadow: '0px 4px 12px rgba(14,19,24,0.12)', transform: [{ rotate: `${tilt}deg` }] }}>
      <Text style={{ color: colours.fg, fontWeight: '700', fontSize: size }} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** A dashed postage stamp: a place and, below it, dates. Decoration only. */
export function Stamp({ title, subtitle, tilt = 8, style }: { title: string; subtitle?: string | null; tilt?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[{ minWidth: 84, maxWidth: 150, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 2.5, borderStyle: 'dashed', borderColor: t.coralText, backgroundColor: t.coralSoft, alignItems: 'center', boxShadow: '0px 4px 12px rgba(80,50,20,0.14)', transform: [{ rotate: `${tilt}deg` }] }, style]}
      {...hidden}>
      <Text style={{ fontFamily: FONT.sans, fontWeight: '700', fontSize: 13, letterSpacing: 0.5, color: t.coralText }} numberOfLines={1}>{title.toUpperCase()}</Text>
      {subtitle ? <Text style={{ fontWeight: '500', fontSize: 11, color: t.coralText }} numberOfLines={1}>{subtitle.toUpperCase()}</Text> : null}
    </View>
  );
}

/** A small photo print: a white border and a slight tilt around a picture. */
export function PrintFrame({ children, tilt = 0, pad = 4, style }: { children: ReactNode; tilt?: number; pad?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ padding: pad, borderRadius: 6, backgroundColor: PRINT.bg, boxShadow: '0px 4px 12px rgba(80,50,20,0.2)', transform: [{ rotate: `${tilt}deg` }] }, style]}>
      <View style={{ borderRadius: 3, overflow: 'hidden' }}>{children}</View>
    </View>
  );
}
