/**
 * The weather for a trip's dates at its destination, from MET Norway's
 * Locationforecast (free, no key, commercial use allowed with a credit: see
 * WEATHER_CREDIT). Only the destination's map point goes out, rounded to about
 * a kilometre: no dates, names or the location you share. The forecast reaches
 * about nine days ahead; for a trip further out Tripley goes by the season
 * there instead, and asks nothing at all.
 */
import { weatherHeaders } from './weather-headers';

export const WEATHER_URL = (process.env.EXPO_PUBLIC_WEATHER_URL || 'https://api.met.no').replace(/\/+$/, '');
/** MET Norway's licence (CC BY 4.0) needs this credit wherever the weather is shown. */
export const WEATHER_CREDIT = 'Weather data from MET Norway';
/** The last day the forecast covers in full, counted from today. */
export const FORECAST_DAYS = 9;

export type Season = 'winter' | 'spring' | 'summer' | 'autumn' | 'tropical';

export type TripWeather =
  | {
      source: 'forecast';
      /** Days the forecast covers. */
      days: number;
      /** The trip's days from today (or its first day) on; more than `days` when it reaches past the forecast. */
      tripDays: number;
      minC: number;
      maxC: number;
      rainyDays: number;
    }
  | {
      source: 'season';
      season: Season;
      /** How far from the equator (degrees, either side): colder and longer winters further out. */
      absLat: number;
      /** The trip's first month, 1–12. */
      month: number;
    };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The season at a latitude in a month (1–12): the tropics have none to speak of; the south's are the other way round. */
export function seasonAt(lat: number, month: number): Season {
  if (Math.abs(lat) < 23.5) return 'tropical';
  const m = lat >= 0 ? month : ((month + 5) % 12) + 1;
  return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
}

/** The forecast request for these dates, given today; null when the trip is over or starts after the forecast ends. */
export function weatherRequest(lat: number, lng: number, start: string, end: string, today: string): { url: string; from: string; to: string } | null {
  if (end < today) return null;
  const from = start < today ? today : start;
  if (daysBetween(today, from) > FORECAST_DAYS) return null;
  const last = iso(Date.parse(today) + FORECAST_DAYS * DAY);
  return { url: `${WEATHER_URL}/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}`, from, to: end < last ? end : last };
}

type Entry = {
  time?: string;
  data?: {
    instant?: { details?: { air_temperature?: number } };
    next_1_hours?: { details?: { precipitation_amount?: number } };
    next_6_hours?: { details?: { precipitation_amount?: number } };
  };
};
export type Locationforecast = { properties?: { timeseries?: Entry[] } };

/**
 * Sums up MET Norway's forecast (hourly at first, then every 6 hours, in UTC)
 * for the days from `from` to `to`, in the destination's solar time (close
 * enough for a day's coldest and warmest). Days with fewer than 4 readings
 * (the last one, or what's left of today) are left out. Null when no day is.
 */
export function summarize(body: Locationforecast, lng: number, from: string, to: string): { days: number; minC: number; maxC: number; rainyDays: number } | null {
  const offset = Math.round(lng / 15) * 3_600_000;
  const series = (body.properties?.timeseries ?? []).filter((e) => typeof e.time === 'string' && !Number.isNaN(Date.parse(e.time)));
  const days = new Map<string, { temps: number[]; rain: number }>();
  const dayOf = (t: number) => {
    const key = iso(t + offset);
    if (!days.has(key)) days.set(key, { temps: [], rain: 0 });
    return days.get(key)!;
  };
  series.forEach((e, i) => {
    const t = Date.parse(e.time!);
    const temp = e.data?.instant?.details?.air_temperature;
    if (typeof temp === 'number') dayOf(t).temps.push(temp);
    // Hourly entries count their next hour; the 6-hourly ones further out, their next 6.
    const next = series[i + 1] ? Date.parse(series[i + 1].time!) : t + 3_600_000;
    const mm = next - t <= 3_600_000 ? e.data?.next_1_hours?.details?.precipitation_amount : e.data?.next_6_hours?.details?.precipitation_amount;
    if (typeof mm === 'number') dayOf(t).rain += mm;
  });
  const kept = [...days.entries()].filter(([day, d]) => day >= from && day <= to && d.temps.length >= 4).map(([, d]) => d);
  if (!kept.length) return null;
  return {
    days: kept.length,
    minC: Math.round(Math.min(...kept.flatMap((d) => d.temps))),
    maxC: Math.round(Math.max(...kept.flatMap((d) => d.temps))),
    rainyDays: kept.filter((d) => d.rain >= 1).length,
  };
}

export async function fetchTripWeather(lat: number, lng: number, start: string, end: string, today: string): Promise<TripWeather | null> {
  if (end < today) return null;
  const season = (): TripWeather => ({ source: 'season', season: seasonAt(lat, Number(start.slice(5, 7))), absLat: Math.abs(lat), month: Number(start.slice(5, 7)) });
  const req = weatherRequest(lat, lng, start, end, today);
  if (!req) return season();
  const res = await fetch(req.url, { headers: weatherHeaders() });
  if (!res.ok) throw new Error(`Weather ${res.status}`);
  const sum = summarize((await res.json()) as Locationforecast, lng, req.from, req.to);
  return sum ? { source: 'forecast', ...sum, tripDays: daysBetween(req.from, end) + 1 } : season();
}

export function describeWeather(w: TripWeather): string {
  if (w.source === 'season') {
    const month = MONTHS[w.month - 1] ?? 'That month';
    const when = w.season === 'tropical' ? `${month} near the equator: warm, with strong sun` : `${month} is ${w.season} there`;
    return `${when}. The forecast shows up ${FORECAST_DAYS} days before the trip.`;
  }
  const range = `${w.minC}–${w.maxC} °C`;
  const rain = w.rainyDays ? `rain on ${w.rainyDays} of ${w.days} ${w.days === 1 ? 'day' : 'days'}` : 'little rain';
  return w.days < w.tripDays ? `Forecast for the first ${w.days} of ${w.tripDays} days: ${range}, ${rain}.` : `Forecast: ${range}, ${rain}.`;
}
