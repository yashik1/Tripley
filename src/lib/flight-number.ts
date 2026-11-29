/**
 * A flight booking's flight number, and where to follow it live.
 *
 * flightNumber() is the app's copy of the one in
 * supabase/functions/_shared/flight.ts (the app can't import from there);
 * tests/unit/flight-number.test.ts checks the two agree.
 */

/** "TP1350" from "TP1350 Lisbon → Porto" or "TP 1350"; null when there isn't one. */
export function flightNumber(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    const m = /\b([A-Z][A-Z0-9]|[A-Z0-9][A-Z]|[A-Z]{3})\s?(\d{1,4}[A-Z]?)\b/.exec((t ?? '').toUpperCase());
    if (m) return `${m[1]}${m[2]}`;
  }
  return null;
}

/**
 * "Track live": the flight on Flightradar24 (live map, status, delays, gates)
 * and on FlightAware. They're public pages; Tripley only links to them.
 */
export function trackUrls(flight: string): { flightradar24: string; flightaware: string } {
  const f = flight.replace(/[^A-Za-z0-9]/g, '');
  return {
    flightradar24: `https://www.flightradar24.com/data/flights/${encodeURIComponent(f.toLowerCase())}`,
    flightaware: `https://www.flightaware.com/live/flight/${encodeURIComponent(f.toUpperCase())}`,
  };
}
