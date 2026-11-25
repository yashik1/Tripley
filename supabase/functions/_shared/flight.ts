/**
 * Live flight status for a flight booking, from AeroDataBox through
 * API.Market (when FLIGHT_STATUS_API_KEY, an API.Market key, is set;
 * otherwise the function says it isn't set up and the app shows nothing).
 * Pure apart from the injected dependencies, so it runs in the unit tests.
 *
 * - Only for a flight you can see (the booking is read as you, so private
 *   bookings stay private), departing between yesterday and two days ahead.
 * - One provider call per flight and day every 10 minutes, whoever asks
 *   (flight_status_cache); each person can ask 10 times a minute.
 * - The answer says where it came from and when.
 */

export type FlightEnd = {
  airport: string | null;
  scheduled: string | null;
  /** The latest time the provider gives: revised, or else predicted. */
  expected: string | null;
  terminal: string | null;
  gate: string | null;
};
export type FlightStatus = {
  flight: string;
  status: string;
  departure: FlightEnd;
  arrival: FlightEnd;
  source: 'AeroDataBox';
  fetched_at: string;
};

/** "TP1350" from "TP1350 Lisbon → Porto" or "TP 1350"; null when there isn't one. */
export function flightNumber(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    const m = /\b([A-Z][A-Z0-9]|[A-Z0-9][A-Z]|[A-Z]{3})\s?(\d{1,4}[A-Z]?)\b/.exec((t ?? '').toUpperCase());
    if (m) return `${m[1]}${m[2]}`;
  }
  return null;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : null);
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const time = (v: unknown) => str(obj(v).local) ?? str(obj(v).utc);

function end(raw: unknown): FlightEnd {
  const r = obj(raw);
  const airport = obj(r.airport);
  return {
    airport: [str(airport.iata), str(airport.name)].filter(Boolean).join(' ') || null,
    scheduled: time(r.scheduledTime),
    expected: time(r.revisedTime) ?? time(r.predictedTime),
    terminal: str(r.terminal),
    gate: str(r.gate),
  };
}

/** AeroDataBox's /flights/number/{number}/{date} answer: the first leg, or null. */
export function parseAeroDataBox(json: unknown, flight: string, fetchedAt: string): FlightStatus | null {
  const list = Array.isArray(json) ? json : [];
  const first = obj(list[0]);
  if (!list.length || !first.departure) return null;
  return { flight, status: str(first.status) ?? 'Unknown', departure: end(first.departure), arrival: end(first.arrival), source: 'AeroDataBox', fetched_at: fetchedAt };
}

/** AeroDataBox on API.Market, its official channel (key in `x-api-market-key`). */
export const AERODATABOX_URL = 'https://prod.api.market/api/v1/aedbx/aerodatabox';

export type FlightDeps = {
  /** An API.Market key with an AeroDataBox subscription (FLIGHT_STATUS_API_KEY). */
  apiKey: string | null;
  now: () => Date;
  /** The booking as the caller sees it (null when they can't). */
  loadBooking: (authorization: string, id: string) => Promise<{ kind: string; title: string; reference: string | null; start_day: string | null } | null>;
  readCache: (flight: string, day: string) => Promise<{ data: FlightStatus; fetched_at: string } | null>;
  writeCache: (flight: string, day: string, data: FlightStatus) => Promise<void>;
  fetchJson: (url: string, headers: Record<string, string>) => Promise<{ status: number; json: unknown }>;
  userId: (authorization: string) => Promise<string | null>;
  allow: (userId: string) => boolean;
};

const CACHE_MS = 10 * 60_000;
const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => day(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000));

export type FlightAnswer =
  | { status: 200; body: { configured: false } | { configured: true; flight: FlightStatus | null; reason?: string } }
  | { status: 400 | 401 | 404 | 429 | 502 | 503; body: { code: string; message: string } };

export async function flightStatus(authorization: string | null, body: Raw, deps: FlightDeps): Promise<FlightAnswer> {
  // Without a key there's nothing to check (and nothing to show).
  if (!deps.apiKey) return { status: 200, body: { configured: false } };
  if (body.probe === true) return { status: 200, body: { configured: true, flight: null } };
  if (!authorization) return { status: 401, body: { code: 'UNAUTHORIZED', message: 'Sign in first.' } };
  const user = await deps.userId(authorization);
  if (!user) return { status: 401, body: { code: 'UNAUTHORIZED', message: 'Sign in first.' } };
  const id = typeof body.booking_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.booking_id) ? body.booking_id : null;
  if (!id) return { status: 400, body: { code: 'BAD_REQUEST', message: 'Which booking?' } };
  const booking = await deps.loadBooking(authorization, id);
  if (!booking || booking.kind !== 'flight') return { status: 404, body: { code: 'NOT_FOUND', message: 'Flight not found.' } };
  const today = day(deps.now());
  if (!booking.start_day || booking.start_day < addDays(today, -1) || booking.start_day > addDays(today, 2)) {
    return { status: 200, body: { configured: true, flight: null, reason: 'Live status is available from two days before the flight.' } };
  }
  const flight = flightNumber(booking.title, booking.reference);
  if (!flight) return { status: 200, body: { configured: true, flight: null, reason: 'Add the flight number (like TP1350) to the booking’s title.' } };

  const cached = await deps.readCache(flight, booking.start_day);
  if (cached && deps.now().getTime() - Date.parse(cached.fetched_at) < CACHE_MS) return { status: 200, body: { configured: true, flight: cached.data } };
  if (!deps.allow(user)) return { status: 429, body: { code: 'RATE_LIMITED', message: 'Too many checks. Try again in a minute.' } };

  const url = `${AERODATABOX_URL}/flights/number/${encodeURIComponent(flight)}/${booking.start_day}?withAircraftImage=false&withLocation=false`;
  const res = await deps.fetchJson(url, { 'x-api-market-key': deps.apiKey, accept: 'application/json' });
  if (res.status === 204 || res.status === 404) {
    return { status: 200, body: { configured: true, flight: null, reason: `No live status found for ${flight} on that day.` } };
  }
  // 429: the API.Market plan's quota is used up for now.
  if (res.status === 429) return { status: 503, body: { code: 'PROVIDER_BUSY', message: 'Flight status is busy. Try again later.' } };
  // 401/403 (a wrong or old key) and anything else; the function logs the status.
  if (res.status !== 200) return { status: 502, body: { code: 'PROVIDER', message: 'The flight status service didn’t answer. Try again later.' } };
  const parsed = parseAeroDataBox(res.json, flight, deps.now().toISOString());
  if (!parsed) return { status: 200, body: { configured: true, flight: null, reason: `No live status found for ${flight} on that day.` } };
  await deps.writeCache(flight, booking.start_day, parsed);
  return { status: 200, body: { configured: true, flight: parsed } };
}
