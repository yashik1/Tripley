/**
 * The "postcards & stickers" colours (the landing page and home), with no React imports so
 * they can be tested on their own (tests/unit/postcard-colours.test.ts).
 */
import type { Theme } from './palettes';
import type { TripStatusKind } from './trip-status';

/** The page behind the landing page and home: warm paper by day; the usual dark page in Dark. */
export function paperOf(t: Theme) {
  return t.scheme === 'dark'
    ? { bg: t.bg, dot: 'rgba(255,255,255,0.07)', line: t.border }
    : { bg: '#FFF7EC', dot: '#EFDCC2', line: '#EAD9C2' };
}

/** A sticker: its colour and the text on it. */
export type Sticker = { bg: string; fg: string };

export const STICKERS = {
  /** "12 sleeps to go!" */
  sunshine: { bg: '#F7C043', fg: '#2B1E03' },
  /** "€84 split 4 ways" */
  sky: { bg: '#2D6FD6', fg: '#FFFFFF' },
  coral: { bg: '#FF7A66', fg: '#2A0E08' },
  /** The "01" on each destination card. */
  number: { bg: '#B4422F', fg: '#FFFFFF' },
} satisfies Record<string, Sticker>;

/** The three "Step" stickers, in order. */
export const STEP_STICKERS: (Sticker & { tilt: number })[] = [
  { ...STICKERS.sunshine, tilt: -4 },
  { ...STICKERS.coral, tilt: 3 },
  { ...STICKERS.sky, tilt: -2 },
];

/** The four friends on the "Ana, Sam +2 are in" sticker (the last wears the palette colour). */
export function crewColours(t: Theme): [string, Sticker][] {
  return [
    ['A', STICKERS.coral],
    ['S', { bg: '#3D82F5', fg: '#FFFFFF' }],
    ['P', { bg: '#F7C043', fg: '#3B2A05' }],
    ['L', { bg: t.primary, fg: t.primaryText }],
  ];
}

/** The postcards are white photo prints with dark handwriting, in both modes. */
export const PRINT = { bg: '#FFFFFF', caption: '#3B302B' };

/** The sticker on a trip saying where it's at: sunny when it's coming up, coral while it's on. */
export function statusSticker(kind: TripStatusKind, t: Theme): Sticker {
  switch (kind) {
    case 'upcoming':
      return STICKERS.sunshine;
    case 'ongoing':
      return STICKERS.coral;
    case 'planning':
      return STICKERS.sky;
    case 'completed':
      return { bg: t.surfaceAlt, fg: t.textMuted };
  }
}
