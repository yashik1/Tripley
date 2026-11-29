/**
 * Your appearance and colour live in two places: this device (so the app opens
 * in your colours at once) and your account (so every device matches). This
 * decides which one wins when they differ.
 *
 * The account's copy may be old: the profile is kept in the offline cache and
 * counts as fresh for a while after a reload, and a reload can cut off the
 * save of a choice you just made. So this device's choice stays until the
 * account has confirmed it, and only a profile fetched after your choice (say,
 * changed on another device since) replaces it.
 */
import type { AppearancePref, PaletteKey } from './palettes';

export type ThemeChoice = { appearance: AppearancePref; palette: PaletteKey };
/** This device's copy. `at`: when it was chosen here (ms). `synced`: the account has it. */
export type DeviceTheme = ThemeChoice & { owner: string; at?: number; synced?: boolean };

export type ThemeSyncAction = { do: 'keep' } | { do: 'send'; prefs: ThemeChoice } | { do: 'adopt'; prefs: ThemeChoice };

export function themeSync(device: DeviceTheme | null, userId: string | null, account: ThemeChoice | null, accountFetchedAt: number): ThemeSyncAction {
  if (!userId || !account) return { do: 'keep' };
  const mine = device && device.owner === userId ? device : null;
  // A copy saved before `synced` was tracked counts as confirmed.
  if (mine && mine.synced === false) return { do: 'send', prefs: { appearance: mine.appearance, palette: mine.palette } };
  if (mine && mine.appearance === account.appearance && mine.palette === account.palette) return { do: 'keep' };
  if (mine && (mine.at ?? 0) >= accountFetchedAt) return { do: 'keep' };
  return { do: 'adopt', prefs: account };
}
