import { describe, expect, it } from 'vitest';

import { airportWeather, cautionFor, describeSymbol, forecastUrl, inForecast, localToUtc, pickForecast, type Locationforecast } from '../../src/lib/flight-weather';

const entry = (time: string, temp: number, wind: number, code: string) => ({
  time,
  data: { instant: { details: { air_temperature: temp, wind_speed: wind } }, next_1_hours: { summary: { symbol_code: code } } },
});
// Lisbon is UTC+0 in winter; Tokyo is UTC+9.
const LISBON: Locationforecast = {
  properties: {
    timeseries: [entry('2026-11-30T07:00:00Z', 15.4, 5.6, 'cloudy'), entry('2026-11-30T08:00:00Z', 16.6, 6.2, 'lightrain'), entry('2026-11-30T09:00:00Z', 17.1, 16.4, 'rainandthunder')],
  },
};

describe('airport weather', () => {
  it('local time to UTC, by the airport’s time zone', () => {
    expect(new Date(localToUtc('2026-11-30', '08:05', 'Europe/Lisbon')).toISOString()).toBe('2026-11-30T08:05:00.000Z');
    expect(new Date(localToUtc('2026-07-30', '08:05', 'Europe/Lisbon')).toISOString()).toBe('2026-07-30T07:05:00.000Z');
    // Just after midnight in Tokyo is the previous day in UTC.
    expect(new Date(localToUtc('2026-12-01', '00:30', 'Asia/Tokyo')).toISOString()).toBe('2026-11-30T15:30:00.000Z');
    expect(new Date(localToUtc('2026-11-30', null, 'Europe/Lisbon')).toISOString()).toBe('2026-11-30T12:00:00.000Z');
  });

  it('the forecast hour nearest the flight, in words', () => {
    const w = pickForecast(LISBON, localToUtc('2026-11-30', '08:05', 'Europe/Lisbon'), 'Europe/Lisbon', '08:05');
    expect(w).toEqual({ at: '08:05', tempC: 17, windMs: 6, words: 'light rain', emoji: '🌧️', caution: null });
  });

  it('a note for weather that can delay flights', () => {
    const w = pickForecast(LISBON, localToUtc('2026-11-30', '09:00', 'Europe/Lisbon'), 'Europe/Lisbon', null);
    expect(w).toMatchObject({ at: '09:00', words: 'rain and thunder', emoji: '⛈️', caution: 'Thunder' });
    expect(cautionFor('cloudy', 16)).toBe('Strong wind');
    expect(cautionFor('heavysnow', 2)).toBe('Snow');
    expect(cautionFor('fog', 2)).toBe('Fog');
    expect(cautionFor('clearsky_day', 3)).toBeNull();
  });

  it('nothing when the forecast doesn’t reach the flight', () => {
    expect(pickForecast(LISBON, localToUtc('2026-12-03', '08:00', 'Europe/Lisbon'), 'Europe/Lisbon', '08:00')).toBeNull();
    expect(pickForecast({}, Date.parse('2026-11-30T08:00:00Z'), 'UTC', null)).toBeNull();
  });

  it('MET Norway’s symbols in plain words', () => {
    expect(describeSymbol('clearsky_day')).toEqual({ words: 'clear sky', emoji: '☀️' });
    expect(describeSymbol('clearsky_night')).toEqual({ words: 'clear sky', emoji: '🌙' });
    expect(describeSymbol('partlycloudy_day')).toEqual({ words: 'partly cloudy', emoji: '⛅' });
    expect(describeSymbol('fair_day').words).toBe('mostly clear');
    expect(describeSymbol('heavyrainshowersandthunder_day').words).toBe('heavy rain showers and thunder');
    expect(describeSymbol('lightsnow').emoji).toBe('🌨️');
    expect(describeSymbol(null).words).toBe('no forecast');
  });

  it('only the rounded map point is sent, and only within the forecast', async () => {
    expect(forecastUrl(38.78132, -9.13592)).toBe('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=38.78&lon=-9.14');
    expect(inForecast('2026-11-30', '2026-11-29')).toBe(true);
    expect(inForecast('2026-12-10', '2026-11-29')).toBe(false);
    expect(inForecast('2026-11-27', '2026-11-29')).toBe(false);
    const asked: string[] = [];
    const fakeFetch = (async (url: string) => {
      asked.push(url);
      return { ok: true, json: async () => LISBON };
    }) as unknown as typeof fetch;
    expect(await airportWeather({ lat: 38.7813, lng: -9.1359 }, '2026-12-20', '08:05', '2026-11-29', fakeFetch)).toBeNull();
    expect(asked).toEqual([]);
    expect((await airportWeather({ lat: 38.7813, lng: -9.1359 }, '2026-11-30', '08:05', '2026-11-29', fakeFetch))?.words).toBe('light rain');
    expect(asked).toEqual(['https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=38.78&lon=-9.14']);
  });
});
