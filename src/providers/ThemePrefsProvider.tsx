/**
 * Your appearance (System, Light, Dark or Sun) and colour palette.
 *
 * Saved on your profile, so every device you sign in on matches, and kept on
 * this device too, so the app opens in your colours before the profile has
 * loaded (on the web, from the very first frame). Signed out: Light and Lime.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Appearance, Platform } from 'react-native';

import { updateProfile } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { themeSync, type DeviceTheme, type ThemeChoice } from '@/lib/theme-sync';
import { useAuth } from '@/providers/AuthProvider';
import {
  DEFAULT_PREFS,
  isAppearancePref,
  isPaletteKey,
  ThemePrefsContext,
  useResolvedScheme,
  useTheme,
  useThemePrefs,
  type ThemePrefs,
} from '@/theme';

const KEY = 'tripley.theme';
type Saved = DeviceTheme;

function parse(raw: string | null | undefined): Saved | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    return v && typeof v.owner === 'string' && isAppearancePref(v.appearance) && isPaletteKey(v.palette)
      ? {
          owner: v.owner,
          appearance: v.appearance,
          palette: v.palette,
          ...(typeof v.at === 'number' ? { at: v.at } : {}),
          ...(typeof v.synced === 'boolean' ? { synced: v.synced } : {}),
        }
      : null;
  } catch {
    return null;
  }
}

// The choice being saved to the account right now, so it isn't sent twice at once.
let sending: string | null = null;

const web = Platform.OS === 'web';
function readWeb(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// This device's copy: a tiny store, read synchronously on the web.
let saved: Saved | null = web ? parse(readWeb()) : null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
function setSaved(next: Saved) {
  saved = next;
  emit();
  const raw = JSON.stringify(next);
  if (web) {
    try {
      localStorage.setItem(KEY, raw);
    } catch {
      // Private browsing or storage off: the choice still applies until reload.
    }
  } else AsyncStorage.setItem(KEY, raw).catch(() => undefined);
}
if (!web) {
  AsyncStorage.getItem(KEY)
    .then((raw) => {
      const v = parse(raw);
      if (v && !saved) {
        saved = v;
        emit();
      }
    })
    .catch(() => undefined);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => saved;

/** Native pickers, alerts and the keyboard follow your choice too (with Sun, the sun's). */
function NativeChrome() {
  const { appearance } = useThemePrefs();
  const scheme = useResolvedScheme();
  useEffect(() => {
    if (web) return;
    try {
      Appearance.setColorScheme(appearance === 'system' ? 'unspecified' : scheme);
    } catch {
      // Older platforms without an override: the app's own colours still follow.
    }
  }, [appearance, scheme]);
  return null;
}

/** On the web: the page background, form controls and browser bar follow the theme. */
function WebChrome() {
  const t = useTheme();
  useEffect(() => {
    if (!web || typeof document === 'undefined') return;
    document.documentElement.style.colorScheme = t.scheme;
    document.body.style.backgroundColor = t.bg;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.scheme === 'dark' ? t.bg : t.primary);
  }, [t]);
  return null;
}

export function ThemePrefsProvider({ children }: { children: ReactNode }) {
  const { ready, user, profile, profileFetchedAt, refreshProfile } = useAuth();
  const local = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [saveError, setSaveError] = useState<string | null>(null);
  const uid = user?.id ?? null;
  const profileAppearance = isAppearancePref(profile?.appearance) ? profile.appearance : null;
  const profilePalette = isPaletteKey(profile?.palette) ? profile.palette : null;

  // Save this device's choice to the account; it counts as confirmed once the account has it.
  const send = useCallback(
    (owner: string, prefs: ThemeChoice) => {
      const key = JSON.stringify([owner, prefs]);
      if (sending === key) return;
      sending = key;
      updateProfile(prefs)
        .then(() => {
          setSaveError(null);
          // Unless it changed meanwhile (that change is being saved too).
          if (saved?.owner === owner && saved.appearance === prefs.appearance && saved.palette === prefs.palette) setSaved({ ...saved, synced: true });
          return refreshProfile();
        })
        .catch((e) => setSaveError(`Saved on this device only. ${errorMessage(e)}`))
        .finally(() => {
          if (sending === key) sending = null;
        });
    },
    [refreshProfile],
  );

  // This device's choice or the account's (src/lib/theme-sync.ts): an older profile, such as the
  // offline copy restored on a reload, never undoes a newer choice made here.
  useEffect(() => {
    const action = themeSync(saved, uid, profileAppearance && profilePalette ? { appearance: profileAppearance, palette: profilePalette } : null, profileFetchedAt);
    if (!uid || action.do === 'keep') return;
    if (action.do === 'send') send(uid, action.prefs);
    else setSaved({ owner: uid, ...action.prefs, at: profileFetchedAt, synced: true });
  }, [uid, profileAppearance, profilePalette, profileFetchedAt, send]);

  // Still signing in: this device's copy (so there's no flash). Signed in: yours. Signed out: the defaults.
  const current =
    !ready && local
      ? local
      : uid && local?.owner === uid
        ? local
        : uid && profileAppearance && profilePalette
          ? { appearance: profileAppearance, palette: profilePalette }
          : DEFAULT_PREFS;
  const { appearance, palette } = current;

  const value = useMemo<ThemePrefs>(() => {
    const apply = (patch: Partial<ThemeChoice>) => {
      if (!uid) return;
      const next = { appearance, palette, ...patch };
      setSaved({ owner: uid, ...next, at: Date.now(), synced: false });
      send(uid, next);
    };
    return {
      appearance,
      palette,
      setAppearance: (a) => apply({ appearance: a }),
      setPalette: (p) => apply({ palette: p }),
      saveError,
    };
  }, [appearance, palette, saveError, uid, send]);

  return (
    <ThemePrefsContext.Provider value={value}>
      <WebChrome />
      <NativeChrome />
      {children}
    </ThemePrefsContext.Provider>
  );
}
