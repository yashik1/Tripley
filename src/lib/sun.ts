/**
 * The sun at a place: when it rises and sets, which part of the day it is, and
 * how the home map is lit. Worked out on the device from the map point and the
 * clock (the sunrise equation, accurate to a minute or two), so it needs no
 * network. No React here, so it can be tested on its own.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Julian date of 1970-01-01 00:00 UTC, and of the J2000 epoch. */
const UNIX_EPOCH_JD = 2440587.5;
const J2000 = 2451545;

export type Place = { lat: number; lng: number };

export type SunDay =
  /** The sun rises and sets: both times are UTC milliseconds. */
  | { kind: 'normal'; sunrise: number; sunset: number; noon: number }
  /** The sun stays up all day (midnight sun) or down all day (polar night). */
  | { kind: 'polar-day' | 'polar-night'; noon: number };

export const isPlace = (p: { lat?: number | null; lng?: number | null } | null | undefined): p is Place =>
  !!p && typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

/** Sunrise and sunset for the solar day at a place whose noon is nearest `now`. */
export function sunDay(now: number, { lat, lng }: Place, dayOffset = 0): SunDay {
  const days = now / DAY_MS + UNIX_EPOCH_JD - J2000;
  const n = Math.round(days + lng / 360) + dayOffset;
  const mean = n - lng / 360;
  const M = (((357.5291 + 0.98560028 * mean) % 360) + 360) % 360;
  const C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = J2000 + mean + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
  const toMs = (jd: number) => Math.round((jd - UNIX_EPOCH_JD) * DAY_MS);
  const noon = toMs(transit);
  if (cosH > 1) return { kind: 'polar-night', noon };
  if (cosH < -1) return { kind: 'polar-day', noon };
  const half = Math.acos(cosH) / RAD / 360;
  return { kind: 'normal', sunrise: toMs(transit - half), sunset: toMs(transit + half), noon };
}

export type SunPhase = 'sunrise' | 'daylight' | 'golden' | 'dusk' | 'night';
export const PHASE_LABEL: Record<SunPhase, string> = {
  sunrise: 'Sun’s coming up',
  daylight: 'Broad daylight',
  golden: 'Golden hour',
  dusk: 'Sundowner time',
  night: 'Night owl hours',
};

/** Which part of the day it is at a place. */
export function sunPhase(now: number, place: Place): SunPhase {
  const d = sunDay(now, place);
  if (d.kind !== 'normal') return d.kind === 'polar-day' ? 'daylight' : 'night';
  const { sunrise, sunset } = d;
  if (now >= sunrise - 0.75 * HOUR_MS && now < sunrise + 0.5 * HOUR_MS) return 'sunrise';
  if (now >= sunrise + 0.5 * HOUR_MS && now < sunset - HOUR_MS) return 'daylight';
  if (now >= sunset - HOUR_MS && now < sunset) return 'golden';
  if (now >= sunset && now < sunset + 0.75 * HOUR_MS) return 'dusk';
  return 'night';
}

/**
 * Light or dark for "Follow the sun": light from a quarter of an hour after
 * sunrise until sunset. Without a place, by this device's clock (07:00-19:00).
 */
export function daylightScheme(now: number, place: Place | null, localHour = new Date(now).getHours()): 'light' | 'dark' {
  if (!place) return localHour >= 7 && localHour < 19 ? 'light' : 'dark';
  const d = sunDay(now, place);
  if (d.kind !== 'normal') return d.kind === 'polar-day' ? 'light' : 'dark';
  return now >= d.sunrise + 0.25 * HOUR_MS && now < d.sunset ? 'light' : 'dark';
}

/** The next sunrise or sunset after `now`, or null where the sun doesn't rise or set today. */
export function nextSunEvent(now: number, place: Place): { kind: 'sunrise' | 'sunset'; at: number } | null {
  for (const offset of [0, 1, 2]) {
    const d = sunDay(now, place, offset);
    if (d.kind !== 'normal') return null;
    if (d.sunrise > now) return { kind: 'sunrise', at: d.sunrise };
    if (d.sunset > now) return { kind: 'sunset', at: d.sunset };
  }
  return null;
}

/**
 * Where the sun (by day) or the moon (by night) is on a half-circle arc:
 * 0 at the left horizon, 1 at the right.
 */
export function skyPosition(now: number, place: Place): { body: 'sun' | 'moon'; progress: number } {
  const d = sunDay(now, place);
  if (d.kind !== 'normal') return { body: d.kind === 'polar-day' ? 'sun' : 'moon', progress: 0.5 };
  if (now >= d.sunrise && now < d.sunset) return { body: 'sun', progress: (now - d.sunrise) / (d.sunset - d.sunrise) };
  // Night: from the previous sunset to the next sunrise.
  const before = now < d.sunrise;
  const other = sunDay(now, place, before ? -1 : 1);
  const start = before ? (other.kind === 'normal' ? other.sunset : d.sunrise - 12 * HOUR_MS) : d.sunset;
  const end = before ? d.sunrise : other.kind === 'normal' ? other.sunrise : d.sunset + 12 * HOUR_MS;
  return { body: 'moon', progress: Math.min(1, Math.max(0, (now - start) / (end - start))) };
}

// ------------------------------------------------------------------ the home map

export type MapLight = {
  land: string;
  water: string;
  park: string;
  major: string;
  minor: string;
  /** Streetlights (0 by day, 1 at night). */
  lights: number;
  /** The soft glow under the route line. */
  glow: number;
};
type Look = 'night' | 'dawn' | 'day' | 'golden' | 'dusk';

/** The map's colours at each part of the day; in between, they blend. */
export const MAP_LOOKS: Record<Look, MapLight> = {
  night: { land: '#0B0F14', water: '#0F1C27', park: '#0F1A14', major: '#1D2731', minor: '#141B23', lights: 1, glow: 0.55 },
  dawn: { land: '#2A2838', water: '#36456A', park: '#2C3833', major: '#4B4660', minor: '#38354A', lights: 0.5, glow: 0.3 },
  day: { land: '#E7EBEE', water: '#BCD6E8', park: '#CFE2C5', major: '#FFFFFF', minor: '#F5F7F8', lights: 0, glow: 0 },
  golden: { land: '#EED8C3', water: '#C4C3D8', park: '#D6CFA8', major: '#FFF4E6', minor: '#F5E5D3', lights: 0.1, glow: 0.1 },
  dusk: { land: '#3A2B3B', water: '#33405F', park: '#322F2E', major: '#5A4559', minor: '#463748', lights: 0.7, glow: 0.4 },
};

/** Blend two #RRGGBB colours (t = 0 is a, 1 is b). */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => {
    const x = (pa >> shift) & 255;
    const y = (pb >> shift) & 255;
    return Math.round(x + (y - x) * t);
  };
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1).toUpperCase()}`;
}

function blend(a: MapLight, b: MapLight, t: number): MapLight {
  const num = (x: number, y: number) => Math.round((x + (y - x) * t) * 100) / 100;
  return {
    land: mixHex(a.land, b.land, t),
    water: mixHex(a.water, b.water, t),
    park: mixHex(a.park, b.park, t),
    major: mixHex(a.major, b.major, t),
    minor: mixHex(a.minor, b.minor, t),
    lights: num(a.lights, b.lights),
    glow: num(a.glow, b.glow),
  };
}

/**
 * How the home map is lit at a place right now. It changes gradually: night,
 * dawn around sunrise, day, golden light in the last hour, dusk after sunset.
 * Without a place, by this device's clock with a 07:00 sunrise and 19:00 sunset.
 */
export function mapLight(now: number, place: Place | null): MapLight {
  let sunrise: number;
  let sunset: number;
  if (place) {
    const d = sunDay(now, place);
    if (d.kind !== 'normal') return MAP_LOOKS[d.kind === 'polar-day' ? 'day' : 'night'];
    ({ sunrise, sunset } = d);
  } else {
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    sunrise = midnight.getTime() + 7 * HOUR_MS;
    sunset = midnight.getTime() + 19 * HOUR_MS;
  }
  // Short winter days near the poles: squeeze the daytime steps to fit.
  const k = Math.min(1, (sunset - sunrise) / (4 * HOUR_MS));
  const stops: [number, Look][] = [
    [sunrise - 0.75 * HOUR_MS, 'night'],
    [sunrise, 'dawn'],
    [sunrise + k * HOUR_MS, 'day'],
    [sunset - k * HOUR_MS, 'day'],
    [sunset - k * 0.2 * HOUR_MS, 'golden'],
    [sunset + 0.5 * HOUR_MS, 'dusk'],
    [sunset + 1.25 * HOUR_MS, 'night'],
  ];
  if (now <= stops[0][0] || now >= stops[stops.length - 1][0]) return MAP_LOOKS.night;
  let i = 0;
  while (i < stops.length - 2 && now >= stops[i + 1][0]) i++;
  const [t0, a] = stops[i];
  const [t1, b] = stops[i + 1];
  return blend(MAP_LOOKS[a], MAP_LOOKS[b], t1 > t0 ? (now - t0) / (t1 - t0) : 1);
}
