import { afterEach, describe, expect, it, vi } from 'vitest';

import { packingSuggestions } from '../../src/lib/packing';
import { describeWeather, fetchTripWeather, seasonAt, summarize, weatherRequest, type Locationforecast } from '../../src/lib/weather';

/** A MET Norway answer: hourly readings, then every 6 hours, as the real one (times in UTC). */
function forecast(readings: { time: string; temp: number; rain1?: number; rain6?: number }[]): Locationforecast {
  return {
    properties: {
      timeseries: readings.map((r) => ({
        time: r.time,
        data: {
          instant: { details: { air_temperature: r.temp } },
          ...(r.rain1 != null ? { next_1_hours: { details: { precipitation_amount: r.rain1 } } } : {}),
          ...(r.rain6 != null ? { next_6_hours: { details: { precipitation_amount: r.rain6 } } } : {}),
        },
      })),
    },
  };
}
const hours = (day: string, from: number, to: number, temp: (h: number) => number, rain1 = 0) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ time: `${day}T${String(from + i).padStart(2, '0')}:00:00Z`, temp: temp(from + i), rain1, rain6: rain1 * 6 }));
const sixHourly = (day: string, temps: number[], rain6: number[]) =>
  temps.map((temp, i) => ({ time: `${day}T${String(i * 6).padStart(2, '0')}:00:00Z`, temp, rain6: rain6[i] }));

describe('trip weather', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks MET Norway for the destination’s map point only (rounded), for a trip within the forecast', () => {
    const soon = weatherRequest(38.7223, -9.1393, '2026-11-20', '2026-11-23', '2026-11-12')!;
    expect(soon).toEqual({ url: 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=38.72&lon=-9.14', from: '2026-11-20', to: '2026-11-21' });
    // Starting on the forecast's last full day still asks; a day later, it doesn't.
    expect(weatherRequest(1, 2, '2026-11-21', '2026-11-25', '2026-11-12')).not.toBeNull();
    expect(weatherRequest(1, 2, '2026-11-22', '2026-11-25', '2026-11-12')).toBeNull();
  });

  it('a trip that already started asks from today; one that ended asks nothing', () => {
    expect(weatherRequest(1, 2, '2026-11-10', '2026-11-14', '2026-11-12')).toMatchObject({ from: '2026-11-12', to: '2026-11-14' });
    expect(weatherRequest(1, 2, '2026-11-01', '2026-11-05', '2026-11-12')).toBeNull();
  });

  it('sums up each day: coldest, warmest and rainy days, in the destination’s time', () => {
    const body = forecast([
      ...hours('2026-11-20', 0, 23, (h) => 8 + (h > 12 ? 24 - h : h) / 2, 0),
      ...sixHourly('2026-11-21', [9.4, 12.6, 18.6, 11], [0, 4.2, 0.1, 0]),
      ...sixHourly('2026-11-22', [7.4, 9, 13, 10], [0.6, 0.6, 0, 0]),
      // The forecast's last day: only two readings, so it's left out.
      ...sixHourly('2026-11-23', [-5, 30], [9, 9]),
    ]);
    expect(summarize(body, 0, '2026-11-20', '2026-11-30')).toEqual({ days: 3, minC: 7, maxC: 19, rainyDays: 2 });
    // Only the trip's days count.
    expect(summarize(body, 0, '2026-11-21', '2026-11-21')).toEqual({ days: 1, minC: 9, maxC: 19, rainyDays: 1 });
    expect(summarize(body, 0, '2026-12-01', '2026-12-03')).toBeNull();
    expect(summarize({}, 0, '2026-11-20', '2026-11-30')).toBeNull();
  });

  it('hourly rain counts each hour once, where hourly readings turn into 6-hourly ones', () => {
    // Hourly until 18:00, then 00:00 the next day: the 18:00 reading's next 6 hours cover the gap.
    const body = forecast([...hours('2026-11-20', 15, 18, () => 10, 0.2), { time: '2026-11-21T00:00:00Z', temp: 9, rain6: 0 }]);
    // 15, 16, 17: one hour each (0.6 mm); 18:00: its next 6 hours (1.2 mm) → 1.8 mm, a rainy day.
    expect(summarize(body, 0, '2026-11-20', '2026-11-20')).toMatchObject({ days: 1, rainyDays: 1 });
  });

  it('days follow the destination’s clock (about 8 hours ahead at 120° east)', () => {
    // 16:00–23:00 UTC is already the next day there.
    const body = forecast([...hours('2026-11-20', 0, 15, () => 20), ...hours('2026-11-20', 16, 23, () => 5)]);
    expect(summarize(body, 120, '2026-11-20', '2026-11-20')).toMatchObject({ minC: 20, maxC: 20 });
    expect(summarize(body, 120, '2026-11-21', '2026-11-21')).toMatchObject({ minC: 5, maxC: 5 });
    expect(summarize(body, 0, '2026-11-20', '2026-11-20')).toMatchObject({ minC: 5, maxC: 20 });
  });

  it('seasons: the south’s are the other way round; the tropics have none', () => {
    expect(seasonAt(41.1, 12)).toBe('winter');
    expect(seasonAt(41.1, 4)).toBe('spring');
    expect(seasonAt(-33.9, 12)).toBe('summer');
    expect(seasonAt(-33.9, 7)).toBe('winter');
    expect(seasonAt(-33.9, 4)).toBe('autumn');
    expect(seasonAt(13.7, 7)).toBe('tropical');
    expect(seasonAt(-8.6, 1)).toBe('tropical');
  });

  it('a trip beyond the forecast goes by the season, without asking anyone', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const w = await fetchTripWeather(41.15, -8.61, '2027-01-10', '2027-01-14', '2026-11-22');
    expect(w).toEqual({ source: 'season', season: 'winter', absLat: 41.15, month: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(describeWeather(w!)).toBe('January is winter there. The forecast shows up 9 days before the trip.');
    expect(describeWeather({ source: 'season', season: 'tropical', absLat: 13.7, month: 7 })).toBe('July near the equator: warm, with strong sun. The forecast shows up 9 days before the trip.');
    expect(await fetchTripWeather(41.15, -8.61, '2026-11-01', '2026-11-05', '2026-11-22')).toBeNull();
  });

  it('a trip within the forecast gets it, without extra headers in a browser; partly covered says so', async () => {
    const body = forecast([...sixHourly('2026-11-30', [6, 9, 14, 8], [0, 3, 0, 0]), ...sixHourly('2026-12-01', [3, 7, 12, 6], [0, 0, 0, 0])]);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const w = await fetchTripWeather(48.86, 2.35, '2026-11-30', '2026-12-03', '2026-11-22');
    expect(fetchMock).toHaveBeenCalledWith('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=48.86&lon=2.35', { headers: {} });
    expect(w).toEqual({ source: 'forecast', days: 2, tripDays: 4, minC: 3, maxC: 14, rainyDays: 1 });
    expect(describeWeather(w!)).toBe('Forecast for the first 2 of 4 days: 3–14 °C, rain on 1 of 2 days.');
    expect(describeWeather({ ...w!, tripDays: 2 } as typeof w & object)).toBe('Forecast: 3–14 °C, rain on 1 of 2 days.');
    // Nothing usable in the answer: back to the season.
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 200 }));
    expect(await fetchTripWeather(48.86, 2.35, '2026-11-30', '2026-12-03', '2026-11-22')).toMatchObject({ source: 'season', season: 'autumn' });
    fetchMock.mockImplementationOnce(async () => new Response('busy', { status: 503 }));
    await expect(fetchTripWeather(48.86, 2.35, '2026-11-30', '2026-12-03', '2026-11-22')).rejects.toThrow('Weather 503');
  });
});

describe('packing suggestions', () => {
  const cold = { source: 'forecast' as const, days: 4, tripDays: 4, minC: 1, maxC: 8, rainyDays: 2 };
  const hot = { source: 'forecast' as const, days: 4, tripDays: 4, minC: 21, maxC: 31, rainyDays: 0 };

  it('cold and wet: coat, gloves, umbrella; flying: passport and liquids bag', () => {
    const titles = packingSuggestions({ nights: 3, weather: cold, bookingKinds: ['flight'], existing: [] }).map((s) => s.title);
    expect(titles).toEqual([
      '4 sets of underwear and socks',
      'Phone charger',
      'Umbrella or rain jacket',
      'Warm coat',
      'Hat, gloves and scarf',
      'Passport or ID',
      'Liquids in a clear bag',
      'Headphones',
    ]);
  });

  it('hot: sun things and water; long trip: laundry; car hire: licence', () => {
    const titles = packingSuggestions({ nights: 9, weather: hot, bookingKinds: ['car'], existing: [] }).map((s) => s.title);
    expect(titles).toContain('8 sets of underwear and socks');
    expect(titles).toContain('Laundry bag');
    expect(titles).toContain('Sunscreen');
    expect(titles).toContain('Reusable water bottle');
    expect(titles).toContain('Driving licence');
    expect(titles).not.toContain('Umbrella or rain jacket');
  });

  it('doesn’t suggest what’s already on the list', () => {
    const titles = packingSuggestions({ nights: 3, weather: cold, bookingKinds: ['flight'], existing: ['Passport', 'umbrella', 'Phone charger (USB-C)', 'Winter coat'] }).map((s) => s.title);
    expect(titles).not.toContain('Passport or ID');
    expect(titles).not.toContain('Umbrella or rain jacket');
    expect(titles).not.toContain('Phone charger');
    expect(titles).not.toContain('Warm coat');
  });

  it('a rain jacket isn’t a warm coat', () => {
    const titles = packingSuggestions({ nights: 3, weather: cold, bookingKinds: [], existing: ['Umbrella or rain jacket'] }).map((s) => s.title);
    expect(titles).toContain('Warm coat');
    expect(titles).not.toContain('Umbrella or rain jacket');
  });

  it('too far ahead for a forecast: a rough guide from the season there', () => {
    const tips = (season: 'winter' | 'spring' | 'summer' | 'autumn' | 'tropical', absLat: number) =>
      packingSuggestions({ nights: null, weather: { source: 'season', season, absLat, month: 1 }, bookingKinds: [], existing: [] });
    expect(tips('winter', 41)).toEqual([
      { title: 'Phone charger', why: 'Every trip' },
      { title: 'Warm coat', why: 'Winter there' },
      { title: 'Hat, gloves and scarf', why: 'Winter there' },
    ]);
    expect(tips('winter', 33.9).map((s) => s.title)).toEqual(['Phone charger', 'Warm jacket']);
    expect(tips('spring', 38.7)).toContainEqual({ title: 'Light jumper', why: 'Spring there, with cooler evenings' });
    expect(tips('autumn', 59.9).map((s) => s.title)).toEqual(['Phone charger', 'Warm jacket']);
    expect(tips('summer', 41).map((s) => s.title)).toEqual(['Phone charger', 'Sunscreen', 'Sunglasses']);
    expect(tips('summer', 64.1).map((s) => s.title)).toContain('Light jumper');
    expect(tips('tropical', 13.7)).toContainEqual({ title: 'Sunscreen', why: 'Strong sun near the equator' });
    // Never rain: a season can't tell.
    for (const s of ['winter', 'spring', 'summer', 'autumn', 'tropical'] as const) expect(tips(s, 45).map((x) => x.title)).not.toContain('Umbrella or rain jacket');
  });

  it('no weather or dates: just the basics', () => {
    expect(packingSuggestions({ nights: null, weather: null, bookingKinds: [], existing: [] }).map((s) => s.title)).toEqual(['Phone charger']);
  });
});
