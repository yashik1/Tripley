import { describe, expect, it } from 'vitest';

import { deviceTimeZone, guessTripTimeZone, timeZoneAt, timeZoneLabel } from '../../src/lib/timezone';

describe('a trip’s time zone', () => {
  it('from the destination’s map point, offline', () => {
    expect(timeZoneAt(38.7223, -9.1393)).toBe('Europe/Lisbon');
    expect(timeZoneAt(15.4909, 73.8278)).toBe('Asia/Kolkata');
    expect(timeZoneAt(-33.8688, 151.2093)).toBe('Australia/Sydney');
  });

  it('nothing for a missing or impossible point', () => {
    expect(timeZoneAt(null, 10)).toBeNull();
    expect(timeZoneAt(Number.NaN, 10)).toBeNull();
    expect(timeZoneAt(95, 10)).toBeNull();
  });

  it('else this device’s', () => {
    expect(guessTripTimeZone({ destination_lat: null, destination_lng: null })).toBe(deviceTimeZone());
    expect(guessTripTimeZone({ destination_lat: 38.7223, destination_lng: -9.1393 })).toBe('Europe/Lisbon');
  });

  it('a readable label with the time there', () => {
    expect(timeZoneLabel('America/New_York', new Date('2026-11-24T17:05:00Z'))).toMatch(/^America\/New York \(.*12:05.* there now\)$/);
    expect(timeZoneLabel('Not/AZone')).toBe('Not/AZone');
  });
});
