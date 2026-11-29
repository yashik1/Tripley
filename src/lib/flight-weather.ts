/**
 * The weather at a flight's departure and arrival airports, at the flight's
 * times, from MET Norway's Locationforecast (free, no key, credited with
 * WEATHER_CREDIT). Only the airport's map point goes out, rounded to about a
 * kilometre. It's weather, not flight status: a note says when it's the kind
 * that can delay flights.
 */
import { timeZoneAt } from './timezone';
import { FORECAST_DAYS, WEATHER_URL } from './weather';
import { weatherHeaders } from './weather-headers';

export type AirportWeather = {
  /** Local time the forecast is for ("08:05"). */
  at: string;
  tempC: number | null;
  windMs: number | null;
  words: string;
  emoji: string;
  /** "Strong wind", "Thunder", "Snow" or "Fog": weather that can delay flights. */
  caution: string | null;
};

const DAY = 86_400_000;
/** Wind this strong (m/s, about 54 km/h) can hold up take-offs and landings. */
export const STRONG_WIND_MS = 15;

/** The request for an airport: its map point, rounded. */
export function forecastUrl(lat: number, lng: number): string {
  return `${WEATHER_URL}/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}`;
}

/** The time zone's offset from UTC at a moment, in ms. */
function offsetAt(t: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return asUtc - Math.floor(t / 1000) * 1000;
}

/** A local day and time ("2026-11-30", "08:05") at a time zone, as a UTC moment. Noon when there's no time. */
export function localToUtc(day: string, time: string | null | undefined, tz: string): number {
  const [h, m] = /^(\d{2}):(\d{2})/.exec(time ?? '')?.slice(1).map(Number) ?? [12, 0];
  const wall = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), h, m);
  // Twice, so a time near a daylight-saving change lands right.
  let t = wall - offsetAt(wall, tz);
  t = wall - offsetAt(t, tz);
  return t;
}

/** "08:05" at a time zone. */
function clock(t: number, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));
}

/** MET Norway's symbol ("lightrainshowers_day") as words and an emoji. */
export function describeSymbol(code: string | null | undefined): { words: string; emoji: string } {
  const base = String(code ?? '').replace(/_(day|night|polartwilight)$/, '');
  const night = /_night$/.test(String(code ?? ''));
  if (!base) return { words: 'no forecast', emoji: '🌡️' };
  const words = base
    .replace('clearsky', 'clear sky')
    .replace('partlycloudy', 'partly cloudy')
    .replace(/^(light|heavy)(?=s?[a-z])/, '$1 ')
    .replace(/(rain|sleet|snow)(showers)/, '$1 $2')
    .replace('andthunder', ' and thunder')
    .replace('fair', 'mostly clear')
    .replace(/\s+/g, ' ')
    .trim();
  const emoji = /thunder/.test(base)
    ? '⛈️'
    : /snow/.test(base)
      ? '🌨️'
      : /sleet/.test(base)
        ? '🌨️'
        : /showers/.test(base)
          ? '🌦️'
          : /rain/.test(base)
            ? '🌧️'
            : base === 'fog'
              ? '🌫️'
              : base === 'cloudy'
                ? '☁️'
                : base === 'partlycloudy'
                  ? '⛅'
                  : night
                    ? '🌙'
                    : base === 'fair'
                      ? '🌤️'
                      : '☀️';
  return { words, emoji };
}

/** Weather that can delay flights, or null. */
export function cautionFor(code: string | null | undefined, windMs: number | null): string | null {
  const base = String(code ?? '');
  if (/thunder/.test(base)) return 'Thunder';
  if (/snow/.test(base)) return 'Snow';
  if (/^fog/.test(base)) return 'Fog';
  if (windMs != null && windMs >= STRONG_WIND_MS) return 'Strong wind';
  return null;
}

type Entry = {
  time?: string;
  data?: {
    instant?: { details?: { air_temperature?: number; wind_speed?: number } };
    next_1_hours?: { summary?: { symbol_code?: string } };
    next_6_hours?: { summary?: { symbol_code?: string } };
  };
};
export type Locationforecast = { properties?: { timeseries?: Entry[] } };

/**
 * The forecast nearest a moment (hourly at first, every 6 hours further
 * out), as it'll read at the airport. Null when the forecast doesn't reach it.
 */
export function pickForecast(body: Locationforecast, when: number, tz: string, time: string | null | undefined): AirportWeather | null {
  let best: { t: number; e: Entry } | null = null;
  for (const e of body.properties?.timeseries ?? []) {
    const t = Date.parse(e.time ?? '');
    if (Number.isNaN(t)) continue;
    if (!best || Math.abs(t - when) < Math.abs(best.t - when)) best = { t, e };
  }
  if (!best || Math.abs(best.t - when) > 3 * 3_600_000) return null;
  const details = best.e.data?.instant?.details ?? {};
  const code = best.e.data?.next_1_hours?.summary?.symbol_code ?? best.e.data?.next_6_hours?.summary?.symbol_code ?? null;
  const tempC = typeof details.air_temperature === 'number' ? Math.round(details.air_temperature) : null;
  const windMs = typeof details.wind_speed === 'number' ? Math.round(details.wind_speed) : null;
  return {
    at: /^\d{2}:\d{2}/.test(time ?? '') ? String(time).slice(0, 5) : clock(best.t, tz),
    tempC,
    windMs,
    ...describeSymbol(code),
    caution: cautionFor(code, windMs),
  };
}

/** Whether a day is within the forecast (yesterday to 9 days ahead). */
export function inForecast(day: string | null | undefined, today: string): boolean {
  if (!day) return false;
  const d = (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY;
  return d >= -1 && d <= FORECAST_DAYS;
}

/** The weather at an airport for a local day and time; null when it's out of the forecast's reach. */
export async function airportWeather(
  airport: { lat: number; lng: number },
  day: string,
  time: string | null | undefined,
  today: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AirportWeather | null> {
  if (!inForecast(day, today)) return null;
  const tz = timeZoneAt(airport.lat, airport.lng) ?? 'UTC';
  const res = await fetchImpl(forecastUrl(airport.lat, airport.lng), { headers: weatherHeaders() });
  if (!res.ok) throw new Error(`Weather ${res.status}`);
  return pickForecast((await res.json()) as Locationforecast, localToUtc(day, time, tz), tz, time);
}
