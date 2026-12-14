import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

import { buildTheme, type AppearancePref, type PaletteKey, type Theme } from './lib/palettes';
import { daylightScheme, isPlace, type Place } from './lib/sun';

export {
  brand,
  buildTheme,
  isAppearancePref,
  isPaletteKey,
  PALETTE_KEYS,
  PALETTES,
  tints,
  type AppearancePref,
  type PaletteKey,
  type Theme,
} from './lib/palettes';

// ------------------------------------------------------------------ preferences

export type ThemePrefs = {
  appearance: AppearancePref;
  palette: PaletteKey;
  setAppearance: (appearance: AppearancePref) => void;
  setPalette: (palette: PaletteKey) => void;
  /** Set when saving to your account failed (the change still applies on this device). */
  saveError: string | null;
};
export const DEFAULT_PREFS = { appearance: 'light' as AppearancePref, palette: 'lime' as PaletteKey };

/** Your appearance and colour (src/providers/ThemePrefsProvider.tsx fills this in). */
export const ThemePrefsContext = createContext<ThemePrefs>({ ...DEFAULT_PREFS, setAppearance: () => undefined, setPalette: () => undefined, saveError: null });
/** Inside a trip that has a theme: the trip's palette, which replaces yours there. */
export const TripPaletteContext = createContext<PaletteKey | null>(null);

export const useThemePrefs = () => useContext(ThemePrefsContext);

// ------------------------------------------------------------------ follow the sun

/** Inside a trip: where it's going, for the Sun appearance there. */
export const TripPlaceContext = createContext<Place | null>(null);

// Outside a trip, Sun goes by the trip on your home screen (set by the Dashboard).
let homePlace: Place | null = null;
const homeListeners = new Set<() => void>();
const subscribeHome = (l: () => void) => {
  homeListeners.add(l);
  return () => {
    homeListeners.delete(l);
  };
};
const getHome = () => homePlace;

/** The home screen's trip: where Sun looks outside a trip. */
export function useSunHomePlace(place: { lat?: number | null; lng?: number | null } | null | undefined) {
  const lat = isPlace(place) ? place.lat : null;
  const lng = isPlace(place) ? place.lng : null;
  useEffect(() => {
    if (lat == null || lng == null || (homePlace?.lat === lat && homePlace.lng === lng)) return;
    homePlace = { lat, lng };
    homeListeners.forEach((l) => l());
  }, [lat, lng]);
}

// One shared clock for everything that follows the sun, ticking only while something does.
const clockListeners = new Set<() => void>();
let clock: ReturnType<typeof setInterval> | null = null;
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  if (!clock) clock = setInterval(() => clockListeners.forEach((f) => f()), 30_000);
  return () => {
    clockListeners.delete(l);
    if (clockListeners.size === 0 && clock) {
      clearInterval(clock);
      clock = null;
    }
  };
}
const still = () => () => undefined;

/**
 * Light from just after sunrise until sunset at a place, else dark; it changes
 * by itself at sunrise and sunset. Off: always 'light' (and no clock).
 */
export function useSunScheme(on: boolean, place: Place | null): 'light' | 'dark' {
  const lat = place?.lat;
  const lng = place?.lng;
  const get = useCallback(
    () => (on ? daylightScheme(Date.now(), lat != null && lng != null ? { lat, lng } : null) : 'light'),
    [on, lat, lng],
  );
  return useSyncExternalStore(on ? subscribeClock : still, get, get);
}

/** Light or dark: your choice, the device's when you chose System, or the sun's when you chose Sun. */
export function useResolvedScheme(): 'light' | 'dark' {
  const system = useColorScheme();
  const { appearance } = useContext(ThemePrefsContext);
  const tripPlace = useContext(TripPlaceContext);
  const home = useSyncExternalStore(subscribeHome, getHome, getHome);
  const sun = useSunScheme(appearance === 'sun', tripPlace ?? home);
  if (appearance === 'sun') return sun;
  if (appearance !== 'system') return appearance;
  return system === 'dark' ? 'dark' : 'light';
}

export function useTheme(): Theme {
  const scheme = useResolvedScheme();
  const { palette } = useContext(ThemePrefsContext);
  const tripPalette = useContext(TripPaletteContext);
  return buildTheme(scheme, tripPalette ?? palette);
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 };

const AVATAR_COLORS = ['#117C78', '#3B6FD8', '#D9583F', '#8B5CF6', '#B7791F', '#D63A7A', '#0891B2', '#4D7C0F'];

/** Stable color per person for avatars and map dots. */
export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
