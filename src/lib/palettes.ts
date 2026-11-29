/**
 * Tripley's colours, with no React or React Native imports (so they can be
 * tested on their own): the light and dark base colours and the palettes.
 */

// Travel palette: warm off-white, deep ink text, teal as the brand colour with
// coral and sunny yellow accents. Buttons use the deep teal so white text on
// them stays readable (WCAG AA); the brighter teal is for accents and progress.
export const light = {
  scheme: 'light' as 'light' | 'dark',
  bg: '#F3F7F6',
  surface: '#FFFFFF',
  surfaceAlt: '#E9F1EE',
  /** Text fields and pickers. */
  field: '#FFFFFF',
  border: '#D6E1DD',
  text: '#11263A',
  textMuted: '#485B67',
  textFaint: '#5C6E79',
  primary: '#117C78',
  primaryPressed: '#0D6663',
  primaryText: '#FFFFFF',
  primarySoft: '#E0F4F0',
  accent: '#14B8A6',
  coral: '#FF7A66',
  coralText: '#B4422F',
  coralSoft: '#FFE6E0',
  yellow: '#F7C043',
  yellowText: '#8A6206',
  yellowSoft: '#FEF1CF',
  sky: '#3D82F5',
  skySoft: '#E0ECFF',
  danger: '#C93B3B',
  dangerSoft: '#FBE5E5',
  success: '#1F8A4C',
  successSoft: '#DDF3E5',
  warning: '#A36A0F',
  warningSoft: '#FCEFD6',
  overlay: 'rgba(17,38,58,0.45)',
  /** Soft elevation for cards (CSS box-shadow syntax, supported on iOS, Android and web). */
  shadow: '0px 1px 2px rgba(17,38,58,0.06), 0px 8px 20px rgba(17,38,58,0.08)',
  shadowRaised: '0px 2px 4px rgba(17,38,58,0.07), 0px 14px 32px rgba(17,38,58,0.12)',
  /** A soft glow in the brand colour under main buttons (set per palette by buildTheme). */
  glow: '',
};

// Dark: a deep page with cards that clearly stand out, visible borders, bright
// text and a bright brand colour, so the app doesn't look flat at night.
export const dark: typeof light = {
  scheme: 'dark',
  bg: '#08121A',
  surface: '#162A33',
  surfaceAlt: '#1E3740',
  field: '#1E3740',
  border: '#2E4A55',
  text: '#F3F8F8',
  textMuted: '#B4C5CB',
  textFaint: '#8EA1A8',
  primary: '#35D8C4',
  primaryPressed: '#2BC0AE',
  primaryText: '#03201D',
  primarySoft: '#103F3A',
  accent: '#5EEAD4',
  coral: '#FF8A75',
  coralText: '#FFB1A3',
  coralSoft: '#442620',
  yellow: '#FFCF5C',
  yellowText: '#FFD66E',
  yellowSoft: '#3F3318',
  sky: '#82B4FF',
  skySoft: '#1B2F50',
  danger: '#FF7373',
  dangerSoft: '#431F1F',
  success: '#55D88C',
  successSoft: '#133B26',
  warning: '#F2B24C',
  warningSoft: '#403016',
  overlay: 'rgba(0,0,0,0.6)',
  shadow: '0px 1px 2px rgba(0,0,0,0.4), 0px 8px 24px rgba(0,0,0,0.28)',
  shadowRaised: '0px 2px 4px rgba(0,0,0,0.4), 0px 14px 36px rgba(0,0,0,0.5)',
  glow: '',
};

/** Brand colours for places with no theme (map markers, app icon, manifest). */
export const brand = { teal: '#117C78', brightTeal: '#18A999', coral: '#FF806E', yellow: '#F5C451', ink: '#172B3A' };

export type Theme = typeof light;

/**
 * Colour pairs (an icon or letter, and its tint) to tell things apart at a
 * glance: teal, coral, yellow, sky. Light mode uses the darker text shades so
 * each stays readable on its tint (tests/unit/theme.test.ts).
 */
export function tints(t: Theme): { fg: string; soft: string }[] {
  const night = t.scheme === 'dark';
  return [
    { fg: t.primary, soft: t.primarySoft },
    { fg: night ? t.coral : t.coralText, soft: t.coralSoft },
    { fg: night ? t.yellow : t.yellowText, soft: t.yellowSoft },
    { fg: night ? t.sky : '#2D6FD6', soft: t.skySoft },
  ];
}

// ------------------------------------------------------------------ palettes

/**
 * Colour palettes: the brand colour for buttons, links, highlights and
 * progress. Everything else (backgrounds, text, coral, yellow, sky) stays the
 * same. Every palette passes WCAG AA in light and dark (tests/unit/theme.test.ts).
 */
export type PaletteKey = 'teal' | 'ocean' | 'sunset' | 'forest' | 'lavender' | 'midnight' | 'berry';
type Accent = Pick<Theme, 'primary' | 'primaryPressed' | 'primaryText' | 'primarySoft' | 'accent'>;
const accent = (primary: string, primaryPressed: string, primaryText: string, primarySoft: string, accentColour: string): Accent => ({
  primary,
  primaryPressed,
  primaryText,
  primarySoft,
  accent: accentColour,
});

export const PALETTES: Record<PaletteKey, { label: string; light: Accent; dark: Accent }> = {
  teal: { label: 'Teal', light: accent('#117C78', '#0D6663', '#FFFFFF', '#E0F4F0', '#14B8A6'), dark: accent('#35D8C4', '#2BC0AE', '#03201D', '#103F3A', '#5EEAD4') },
  ocean: { label: 'Ocean', light: accent('#1D5FBF', '#174D9C', '#FFFFFF', '#E6EEFB', '#3B82F6'), dark: accent('#6AA8FF', '#4F8FEF', '#04162E', '#15294A', '#6AA8FF') },
  sunset: { label: 'Sunset', light: accent('#B9420E', '#97350B', '#FFFFFF', '#FDEDE2', '#F97316'), dark: accent('#FF9A5C', '#F07F3C', '#2A1204', '#3D2414', '#FF9A5C') },
  forest: { label: 'Forest', light: accent('#2E7533', '#245C28', '#FFFFFF', '#E7F3E7', '#43A047'), dark: accent('#6CCB74', '#52B35B', '#062008', '#173322', '#6CCB74') },
  lavender: { label: 'Lavender', light: accent('#6A4BC4', '#563AA6', '#FFFFFF', '#EFEAFC', '#8B6FE0'), dark: accent('#B49CFF', '#9C82F2', '#1A1033', '#2A2247', '#B49CFF') },
  midnight: { label: 'Midnight', light: accent('#2F3E9E', '#25317F', '#FFFFFF', '#E8EAF7', '#5C6BC0'), dark: accent('#8C9EFF', '#7486F0', '#0B1033', '#1C2347', '#8C9EFF') },
  berry: { label: 'Berry', light: accent('#B0245F', '#8F1D4D', '#FFFFFF', '#FCE8F1', '#EC4899'), dark: accent('#FF7AB6', '#F0609F', '#2E0618', '#3D1A2B', '#FF7AB6') },
};
export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];
export const isPaletteKey = (v: unknown): v is PaletteKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PALETTES, v);

export type AppearancePref = 'system' | 'light' | 'dark';
export const isAppearancePref = (v: unknown): v is AppearancePref => v === 'system' || v === 'light' || v === 'dark';

/** #RRGGBB as rgba() with an alpha. */
function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const built = new Map<string, Theme>();
/** The full set of colours for a scheme and palette (the same object each time, so it's safe in hook deps). */
export function buildTheme(scheme: 'light' | 'dark', palette: PaletteKey = 'teal'): Theme {
  const key = `${scheme}:${palette}`;
  let theme = built.get(key);
  if (!theme) {
    const colours = PALETTES[palette][scheme];
    theme = { ...(scheme === 'dark' ? dark : light), ...colours, glow: `0px 6px 20px ${withAlpha(colours.primary, scheme === 'dark' ? 0.32 : 0.28)}` };
    built.set(key, theme);
  }
  return theme;
}


// ------------------------------------------------------------------ trip photo backdrop

/**
 * How much of the page colour covers a trip's photo when it's the page
 * background (src/components/Backdrop.tsx): BACKDROP_TINT over the whole page
 * (the margins), plus SHEET_TINT behind the content column. Behind text the
 * photo only tints: 18% shows in dark mode, 3% in light mode, as grey text on
 * a light page has little contrast to spare (tests/unit/backdrop.test.ts).
 */
export const BACKDROP_TINT = { light: 0.42, dark: 0.5 };
export const SHEET_TINT = { light: 0.95, dark: 0.64 };
