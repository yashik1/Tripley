import { describe, expect, it } from 'vitest';

import { themeSync } from '@/lib/theme-sync';

const me = 'user-1';
const dark = { appearance: 'dark', palette: 'berry' } as const;
const old = { appearance: 'system', palette: 'teal' } as const;

describe('your theme: this device’s choice and your account’s', () => {
  it('a choice the account hasn’t confirmed is sent again, never replaced by the account’s older copy', () => {
    // E.g. the page was reloaded before the save finished.
    expect(themeSync({ owner: me, ...dark, at: 2000, synced: false }, me, old, 5000)).toEqual({ do: 'send', prefs: dark });
  });

  it('a profile fetched before your choice (the offline copy restored on reload) doesn’t undo it', () => {
    expect(themeSync({ owner: me, ...dark, at: 2000, synced: true }, me, old, 1500)).toEqual({ do: 'keep' });
  });

  it('a profile fetched after your choice wins: another device changed it since', () => {
    expect(themeSync({ owner: me, ...dark, at: 2000, synced: true }, me, old, 9000)).toEqual({ do: 'adopt', prefs: old });
  });

  it('nothing to do when they agree', () => {
    expect(themeSync({ owner: me, ...dark, at: 2000, synced: true }, me, dark, 9000)).toEqual({ do: 'keep' });
  });

  it('a new device, or another account’s copy, takes the account’s choice', () => {
    expect(themeSync(null, me, dark, 1)).toEqual({ do: 'adopt', prefs: dark });
    expect(themeSync({ owner: 'someone-else', ...old, at: 9999, synced: false }, me, dark, 1)).toEqual({ do: 'adopt', prefs: dark });
  });

  it('a copy saved before this was tracked counts as confirmed and old, so the account wins as before', () => {
    expect(themeSync({ owner: me, ...old }, me, dark, 1)).toEqual({ do: 'adopt', prefs: dark });
  });

  it('signed out, or no theme on the profile yet: nothing to do', () => {
    expect(themeSync({ owner: me, ...dark, at: 1, synced: false }, null, old, 5)).toEqual({ do: 'keep' });
    expect(themeSync({ owner: me, ...dark, at: 1, synced: true }, me, null, 5)).toEqual({ do: 'keep' });
  });
});
