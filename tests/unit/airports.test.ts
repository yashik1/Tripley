import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@/config', () => ({ config: { appDomain: 'tripley.app' } }));

const { airportLabel, airportsUrl, findAirport, toAirports } = await import('../../src/lib/airports');

const LIST = toAirports(JSON.parse(readFileSync(path.resolve(__dirname, '../../public/airports.json'), 'utf8')));

describe('the airport list (public/airports.json)', () => {
  it('has the big airports in the right places', () => {
    expect(LIST.size).toBeGreaterThan(2500);
    const near = (code: string, lat: number, lng: number) => {
      const a = LIST.get(code)!;
      expect(Math.abs(a.lat - lat) < 0.1 && Math.abs(a.lng - lng) < 0.1, code).toBe(true);
    };
    near('LIS', 38.78, -9.13);
    near('OPO', 41.25, -8.68);
    near('JFK', 40.64, -73.78);
    near('LHR', 51.47, -0.46);
    near('BOM', 19.09, 72.87);
    expect(LIST.get('LHR')?.large).toBe(true);
  });

  it('skips rows that don’t look right', () => {
    expect(toAirports([['LIS', 'x', 'Lisbon', 38.7, -9.1, 'L'], ['bad', 'x', 'y', 1, 2, 'M'], ['OPO', 'x', 'Porto', 'n', 2, 'M'], 'junk']).size).toBe(1);
    expect(toAirports({}).size).toBe(0);
  });
});

describe('finding a booking’s airport', () => {
  it('by IATA code, bracketed first', () => {
    expect(findAirport('Lisbon (LIS)', LIST)?.code).toBe('LIS');
    expect(findAirport('LIS', LIST)?.code).toBe('LIS');
    expect(findAirport('lis', LIST)?.code).toBe('LIS');
    expect(findAirport('TAP flight from OPO (LIS)', LIST)?.code).toBe('LIS');
    expect(findAirport('Terminal 1, LHR', LIST)?.code).toBe('LHR');
  });

  it('else by city, a large airport first', () => {
    expect(findAirport('Porto', LIST)?.code).toBe('OPO');
    expect(findAirport('Lisbon, Portugal', LIST)?.code).toBe('LIS');
    expect(findAirport('São Paulo', LIST)?.code).toBe('GRU');
    expect(LIST.get(findAirport('London', LIST)!.code)?.large).toBe(true);
  });

  it('nothing for text that isn’t an airport', () => {
    expect(findAirport('Hotel Avenida', LIST)).toBeNull();
    expect(findAirport('', LIST)).toBeNull();
    expect(findAirport(null, LIST)).toBeNull();
    expect(findAirport('the old town', LIST)).toBeNull();
  });

  it('labels and where the list is', () => {
    expect(airportLabel(LIST.get('LIS')!)).toBe('Lisbon (LIS)');
    expect(airportLabel(LIST.get('SYD')!)).toBe('Sydney (SYD)');
    expect(airportsUrl()).toBe('https://tripley.app/airports.json');
  });
});
