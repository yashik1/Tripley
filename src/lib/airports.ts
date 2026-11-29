/**
 * Airports for a flight booking's weather: from public/airports.json (built
 * by scripts/build-airports.cjs from OurAirports, public domain), fetched
 * once, only when a flight needs it. A booking's "From" and "To" are matched
 * by IATA code ("LIS", "Lisbon (LIS)"), else by city name.
 */
import { Platform } from 'react-native';

import { config } from '@/config';

export type Airport = { code: string; name: string; city: string; lat: number; lng: number; large: boolean };
type Row = [string, string, string, number, number, string];

/** Where the list is: this site on the web, the app's domain in the apps. */
export function airportsUrl(): string {
  const here = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : null;
  return `${here && /^https?:\/\//.test(here) ? here : `https://${config.appDomain}`}/airports.json`;
}

/** The list as a map by IATA code; rows that don't look right are skipped. */
export function toAirports(rows: unknown): Map<string, Airport> {
  const out = new Map<string, Airport>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Row[]) {
    if (!Array.isArray(r) || !/^[A-Z]{3}$/.test(String(r[0])) || !Number.isFinite(r[3]) || !Number.isFinite(r[4])) continue;
    out.set(r[0], { code: r[0], name: String(r[1] ?? ''), city: String(r[2] ?? ''), lat: r[3], lng: r[4], large: r[5] === 'L' });
  }
  return out;
}

let cached: Promise<Map<string, Airport>> | null = null;
/** The list, fetched once per app session. */
export function loadAirports(fetchImpl: typeof fetch = fetch): Promise<Map<string, Airport>> {
  if (!cached) {
    cached = fetchImpl(airportsUrl())
      .then((r) => {
        if (!r.ok) throw new Error(`Airports ${r.status}`);
        return r.json();
      })
      .then(toAirports)
      .catch((e) => {
        cached = null;
        throw e;
      });
  }
  return cached;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The airport a booking's "From" or "To" means: an IATA code in it (one in
 * brackets first), else a city of that name (a large airport first, then by
 * code). Null when nothing matches.
 */
export function findAirport(text: string | null | undefined, airports: Map<string, Airport>): Airport | null {
  const t = (text ?? '').trim();
  if (!t || !airports.size) return null;
  const bracketed = [...t.matchAll(/\(\s*([A-Z]{3})\s*\)/g)].map((m) => m[1]);
  const codes = [...bracketed, ...[...t.matchAll(/\b([A-Z]{3})\b/g)].map((m) => m[1])];
  for (const c of codes) {
    const a = airports.get(c);
    if (a) return a;
  }
  // A bare code typed in lower case ("lis").
  if (/^[a-z]{3}$/i.test(t)) {
    const a = airports.get(t.toUpperCase());
    if (a) return a;
  }
  const city = fold(t.split(/[,\-→>/]|\bto\b/)[0] ?? '');
  if (city.length < 3) return null;
  let best: Airport | null = null;
  for (const a of airports.values()) {
    if (fold(a.city) !== city) continue;
    if (!best || (a.large && !best.large) || (a.large === best.large && a.code < best.code)) best = a;
  }
  return best;
}

/** "Lisbon (LIS)": the city, or the airport's name when there's no city. */
export function airportLabel(a: Airport): string {
  const city = a.city.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  return `${city || a.name} (${a.code})`;
}
