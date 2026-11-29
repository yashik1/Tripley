import { describe, expect, it } from 'vitest';

import { buildTheme, dark, isAppearancePref, isPaletteKey, light, PALETTE_KEYS, PALETTES, tints } from '../../src/lib/palettes';

/** WCAG 2 contrast ratio between two #RRGGBB colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255]
      .map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('colour palettes', () => {
  it('Teal is the default, with the brand colours of the base look', () => {
    expect(buildTheme('light', 'teal')).toMatchObject({ primary: '#117C78', primaryPressed: '#0D6663', primarySoft: '#E0F4F0', accent: '#14B8A6', bg: light.bg });
    expect(buildTheme('dark', 'teal')).toMatchObject({ primary: '#35D8C4', primaryText: '#03201D', primarySoft: '#103F3A', bg: dark.bg });
    expect(buildTheme('light')).toBe(buildTheme('light', 'teal'));
  });

  it('main buttons glow in their own palette’s colour', () => {
    expect(buildTheme('dark', 'teal').glow).toBe('0px 6px 20px rgba(53,216,196,0.32)');
    expect(buildTheme('light', 'berry').glow).toContain('rgba(176,36,95,');
  });

  for (const [scheme, t] of [['light', light], ['dark', dark]] as const) {
    it(`${scheme}: text, grey text and borders read clearly on the page and on cards`, () => {
      for (const [where, back] of [['page', t.bg], ['card', t.surface], ['field', t.surfaceAlt]] as const) {
        expect(contrast(t.text, back), `text on the ${where} (AAA)`).toBeGreaterThanOrEqual(7);
        expect(contrast(t.textMuted, back), `grey text on the ${where}`).toBeGreaterThanOrEqual(6);
        expect(contrast(t.textFaint, back), `faint text on the ${where}`).toBeGreaterThanOrEqual(4.5);
      }
      // Cards stand apart from the page, and borders from cards.
      expect(contrast(t.surface, t.bg), 'cards on the page').toBeGreaterThanOrEqual(scheme === 'dark' ? 1.25 : 1.05);
      expect(contrast(t.border, t.surface), 'borders on cards').toBeGreaterThanOrEqual(1.25);
    });
  }

  it('only the brand colours change between palettes', () => {
    const a = buildTheme('dark', 'ocean');
    const b = buildTheme('dark', 'berry');
    for (const k of ['bg', 'surface', 'text', 'textMuted', 'coral', 'yellow', 'danger', 'success'] as const) expect(a[k]).toBe(b[k]);
    expect(a.primary).not.toBe(b.primary);
  });

  for (const key of PALETTE_KEYS) {
    for (const scheme of ['light', 'dark'] as const) {
      it(`${PALETTES[key].label} (${scheme}) passes WCAG AA`, () => {
        const t = buildTheme(scheme, key);
        expect(contrast(t.primaryText, t.primary), 'button text on the button').toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.primaryText, t.primaryPressed), 'button text when pressed').toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.primary, t.bg), 'brand colour on the background').toBeGreaterThanOrEqual(3);
        expect(contrast(t.primary, t.surface), 'brand colour on cards').toBeGreaterThanOrEqual(3);
        expect(contrast(t.text, t.primarySoft), 'body text on soft tints').toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.primary, t.primarySoft), 'brand text on soft tints').toBeGreaterThanOrEqual(3);
      });
    }
  }

  for (const key of PALETTE_KEYS) {
    for (const scheme of ['light', 'dark'] as const) {
      it(`${PALETTES[key].label} (${scheme}): each colour pair reads on its tint and on cards`, () => {
        const t = buildTheme(scheme, key);
        for (const { fg, soft } of tints(t)) {
          expect(contrast(fg, soft), `${fg} on ${soft}`).toBeGreaterThanOrEqual(3);
          expect(contrast(fg, t.surface), `${fg} on cards`).toBeGreaterThanOrEqual(3);
        }
      });
    }
  }

  it('recognises saved values, and nothing else', () => {
    expect(PALETTE_KEYS).toEqual(['teal', 'ocean', 'sunset', 'forest', 'lavender', 'midnight', 'berry']);
    expect(isPaletteKey('ocean')).toBe(true);
    expect(isPaletteKey('toString')).toBe(false);
    expect(isPaletteKey('rainbow')).toBe(false);
    expect(isAppearancePref('dark')).toBe(true);
    expect(isAppearancePref('auto')).toBe(false);
  });
});
