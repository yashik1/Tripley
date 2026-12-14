import { describe, expect, it } from 'vitest';

import { daylightScheme, isPlace, MAP_LOOKS, mapLight, mixHex, nextSunEvent, skyPosition, sunDay, sunPhase } from '../../src/lib/sun';

const at = (iso: string) => Date.parse(iso);
const clock = (ms: number, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
/** Minutes between a worked-out time and a published one ("HH:MM", local). */
const off = (ms: number, tz: string, expected: string) => {
  const [h, m] = clock(ms, tz).split(':').map(Number);
  const [eh, em] = expected.split(':').map(Number);
  return Math.abs(h * 60 + m - (eh * 60 + em));
};

const LISBON = { lat: 38.7223, lng: -9.1393 };

describe('sunrise and sunset', () => {
  // Published times (timeanddate.com), to within two minutes.
  for (const [name, iso, place, tz, rise, set] of [
    ['London, midsummer', '2027-06-21T12:00:00Z', { lat: 51.5074, lng: -0.1278 }, 'Europe/London', '04:43', '21:21'],
    ['Sydney, midsummer', '2026-12-21T02:00:00Z', { lat: -33.8688, lng: 151.2093 }, 'Australia/Sydney', '05:41', '20:05'],
    ['Tokyo, New Year', '2027-01-01T03:00:00Z', { lat: 35.6762, lng: 139.6503 }, 'Asia/Tokyo', '06:51', '16:38'],
    ['Los Angeles, 4 July', '2027-07-04T20:00:00Z', { lat: 34.0522, lng: -118.2437 }, 'America/Los_Angeles', '05:47', '20:08'],
  ] as const) {
    it(name, () => {
      const d = sunDay(at(iso), place);
      if (d.kind !== 'normal') throw new Error(d.kind);
      expect(off(d.sunrise, tz, rise)).toBeLessThanOrEqual(2);
      expect(off(d.sunset, tz, set)).toBeLessThanOrEqual(2);
    });
  }

  it('gives the same day all evening and the coming day in the small hours', () => {
    const evening = sunDay(at('2027-05-01T22:30:00Z'), LISBON);
    const afternoon = sunDay(at('2027-05-01T15:00:00Z'), LISBON);
    expect(evening).toEqual(afternoon);
    // Lisbon's solar noon is about 12:37 UTC, so 02:00 UTC is nearer the next one.
    const early = sunDay(at('2027-05-02T02:00:00Z'), LISBON);
    if (early.kind !== 'normal' || afternoon.kind !== 'normal') throw new Error('polar');
    expect(early.sunrise - afternoon.sunrise).toBeGreaterThan(23 * 3_600_000);
  });

  it('knows the midnight sun and the polar night', () => {
    const tromso = { lat: 69.6492, lng: 18.9553 };
    expect(sunDay(at('2026-12-15T11:00:00Z'), tromso).kind).toBe('polar-night');
    expect(sunDay(at('2027-06-21T11:00:00Z'), tromso).kind).toBe('polar-day');
    expect(daylightScheme(at('2026-12-15T11:00:00Z'), tromso)).toBe('dark');
    expect(daylightScheme(at('2027-06-21T23:00:00Z'), tromso)).toBe('light');
    expect(nextSunEvent(at('2026-12-15T11:00:00Z'), tromso)).toBeNull();
    expect(sunPhase(at('2027-06-21T23:00:00Z'), tromso)).toBe('daylight');
  });

  it('accepts only real map points', () => {
    expect(isPlace(LISBON)).toBe(true);
    expect(isPlace({ lat: null, lng: 3 })).toBe(false);
    expect(isPlace({ lat: 91, lng: 0 })).toBe(false);
    expect(isPlace({ lat: Number.NaN, lng: 0 })).toBe(false);
    expect(isPlace(null)).toBe(false);
  });
});

describe('the part of the day in Lisbon on 1 May (sunrise 06:39, sunset 20:27)', () => {
  for (const [utc, phase, scheme, next] of [
    ['05:00', 'sunrise', 'dark', 'sunrise'],
    ['06:30', 'daylight', 'light', 'sunset'],
    ['12:00', 'daylight', 'light', 'sunset'],
    ['19:00', 'golden', 'light', 'sunset'],
    ['19:40', 'dusk', 'dark', 'sunrise'],
    ['22:30', 'night', 'dark', 'sunrise'],
  ] as const) {
    it(`${utc} UTC: ${phase}, ${scheme}`, () => {
      const now = at(`2027-05-01T${utc}:00Z`);
      expect(sunPhase(now, LISBON)).toBe(phase);
      expect(daylightScheme(now, LISBON)).toBe(scheme);
      expect(nextSunEvent(now, LISBON)?.kind).toBe(next);
      expect(nextSunEvent(now, LISBON)!.at).toBeGreaterThan(now);
    });
  }

  it('moves the sun across the sky by day and the moon by night', () => {
    const noon = skyPosition(at('2027-05-01T12:33:00Z'), LISBON);
    expect(noon.body).toBe('sun');
    expect(noon.progress).toBeCloseTo(0.5, 1);
    const late = skyPosition(at('2027-05-01T23:30:00Z'), LISBON);
    const later = skyPosition(at('2027-05-02T03:30:00Z'), LISBON);
    expect(late.body).toBe('moon');
    expect(later.progress).toBeGreaterThan(late.progress);
  });

  it('without a place, goes by this device’s clock', () => {
    expect(daylightScheme(0, null, 6)).toBe('dark');
    expect(daylightScheme(0, null, 7)).toBe('light');
    expect(daylightScheme(0, null, 18)).toBe('light');
    expect(daylightScheme(0, null, 19)).toBe('dark');
  });
});

describe('the home map lighting', () => {
  it('is the day look at midday and the night look late at night', () => {
    expect(mapLight(at('2027-05-01T12:00:00Z'), LISBON)).toEqual(MAP_LOOKS.day);
    expect(mapLight(at('2027-05-01T23:30:00Z'), LISBON)).toEqual(MAP_LOOKS.night);
  });

  it('turns the streetlights on gradually after sunset', () => {
    const lights = ['19:00', '19:30', '20:00', '20:40', '21:15'].map((h) => mapLight(at(`2027-05-01T${h}:00Z`), LISBON).lights);
    for (let i = 1; i < lights.length; i++) expect(lights[i]).toBeGreaterThanOrEqual(lights[i - 1]);
    expect(lights[0]).toBeLessThan(0.2);
    expect(lights[lights.length - 1]).toBe(1);
  });

  it('blends colours', () => {
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#0B0F14', '#E7EBEE', 0)).toBe('#0B0F14');
    expect(mixHex('#0B0F14', '#E7EBEE', 1)).toBe('#E7EBEE');
  });

  it('stays in order on very short winter days', () => {
    const north = { lat: 66.3, lng: 25.7 }; // Near the Arctic Circle in December: about two hours of sun.
    for (let m = 0; m < 24 * 60; m += 20) {
      const light = mapLight(at('2026-12-20T00:00:00Z') + m * 60_000, north);
      expect(light.lights).toBeGreaterThanOrEqual(0);
      expect(light.lights).toBeLessThanOrEqual(1);
      expect(light.land).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});
