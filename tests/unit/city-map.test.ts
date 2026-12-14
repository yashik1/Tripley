import { describe, expect, it } from 'vitest';

import { cityMap, seeded } from '../../src/lib/city-map';

describe('the illustrated street map', () => {
  it('is the same for a trip every time, and different between trips', () => {
    expect(cityMap('trip-a', 390, 360)).toEqual(cityMap('trip-a', 390, 360));
    expect(cityMap('trip-a', 390, 360).route).not.toBe(cityMap('trip-b', 390, 360).route);
  });

  it('draws real numbers only, at any card size', () => {
    for (const [w, h] of [[320, 300], [390, 360], [1160, 380], [1, 1], [0, 0]] as const) {
      for (const seed of ['a', 'lisbon', '6f1c2a40-0000-4000-8000-000000000000']) {
        const m = cityMap(seed, w, h);
        const all = [...m.major, ...m.minor, m.water, m.park, m.route].join(' ');
        expect(all).not.toMatch(/NaN|Infinity|undefined/);
        expect(m.stops.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('puts streetlights and stops on the card, with the walk above the panel', () => {
    const w = 390;
    const h = 360;
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const m = cityMap(seed, w, h);
      expect(m.lights.length).toBeGreaterThan(4);
      for (const p of [...m.lights, ...m.stops]) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(w);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(h);
      }
      for (const s of m.stops) expect(s.y).toBeLessThan(h * 0.65);
    }
  });

  it('has a seeded random source between 0 and 1', () => {
    const r = seeded('x');
    for (let i = 0; i < 100; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
