import { describe, expect, it } from 'vitest';

import { crewColours, paperOf, PRINT, statusSticker, STEP_STICKERS, STICKERS } from '../../src/lib/postcard-colours';
import { buildTheme, PALETTE_KEYS, tints } from '../../src/lib/palettes';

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

describe('postcards & stickers colours (landing page and home)', () => {
  it('is warm paper by day and the usual dark page in Dark', () => {
    expect(paperOf(buildTheme('light', 'lime')).bg).toBe('#FFF7EC');
    const night = buildTheme('dark', 'teal');
    expect(paperOf(night).bg).toBe(night.bg);
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const key of PALETTE_KEYS) {
      const t = buildTheme(scheme, key);
      const paper = paperOf(t).bg;
      it(`${scheme} / ${key}: text, coral labels, links and buttons read clearly on the paper`, () => {
        for (const [where, back] of [['paper', paper], ['card', t.surface]] as const) {
          expect(contrast(t.text, back), `text on the ${where}`).toBeGreaterThanOrEqual(7);
          expect(contrast(t.textMuted, back), `grey text on the ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.textFaint, back), `faint text on the ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.coralText, back), `coral labels on the ${where}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(t.primary, paper), 'the palette colour ("together.", buttons) on the paper').toBeGreaterThanOrEqual(3);
        expect(contrast(t.primaryText, t.primary), 'button text').toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.coralText, t.coralSoft), 'the stamp').toBeGreaterThanOrEqual(4.5);
        for (const { fg, soft } of tints(t)) expect(contrast(fg, soft), 'destination tags').toBeGreaterThanOrEqual(3);
        for (const [letter, { fg, bg }] of crewColours(t)) expect(contrast(fg, bg), `the "${letter}" on the crew sticker`).toBeGreaterThanOrEqual(3);
        for (const kind of ['planning', 'upcoming', 'ongoing', 'completed'] as const) {
          const { fg, bg } = statusSticker(kind, t);
          expect(contrast(fg, bg), `the "${kind}" sticker on a trip`).toBeGreaterThanOrEqual(4.5);
        }
        for (const { fg, soft } of tints(t)) {
          expect(contrast(t.text, soft), 'labels on the home shortcut stickers').toBeGreaterThanOrEqual(4.5);
          expect(contrast(fg, t.surface), 'icons in their white circles').toBeGreaterThanOrEqual(3);
        }
      });
    }
  }

  it('every sticker and the postcard captions are readable', () => {
    for (const [name, { fg, bg }] of Object.entries(STICKERS)) expect(contrast(fg, bg), name).toBeGreaterThanOrEqual(4.5);
    STEP_STICKERS.forEach(({ fg, bg }, i) => expect(contrast(fg, bg), `step ${i + 1}`).toBeGreaterThanOrEqual(4.5));
    expect(contrast(PRINT.caption, PRINT.bg)).toBeGreaterThanOrEqual(7);
  });
});
