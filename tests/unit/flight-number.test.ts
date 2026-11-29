import { describe, expect, it } from 'vitest';

import { flightNumber as serverFlightNumber } from '../../supabase/functions/_shared/flight.ts';
import { flightNumber, trackUrls } from '../../src/lib/flight-number';

const SAMPLES: (string | null)[][] = [
  ['TP1350 Lisbon → Porto'],
  ['Flight ba 2490 home'],
  ['U2 8123'],
  ['Lisbon to Porto', 'EZY123'],
  ['Train to Porto', null],
  ['Home', 'ABC123'],
  ['LH400 Frankfurt-New York'],
  ['', ''],
];

describe('the flight number', () => {
  it('the app and the server read it the same way', () => {
    for (const s of SAMPLES) expect(flightNumber(...s), JSON.stringify(s)).toBe(serverFlightNumber(...s));
  });

  it('from the title or the code', () => {
    expect(flightNumber('TP1350 Lisbon → Porto')).toBe('TP1350');
    expect(flightNumber('Train to Porto', null)).toBeNull();
  });
});

describe('Track live', () => {
  it('Flightradar24 and FlightAware pages for the flight', () => {
    expect(trackUrls('TP1350')).toEqual({
      flightradar24: 'https://www.flightradar24.com/data/flights/tp1350',
      flightaware: 'https://www.flightaware.com/live/flight/TP1350',
    });
  });

  it('nothing but letters and digits reach the address', () => {
    expect(trackUrls('TP1350/../x?y').flightradar24).toBe('https://www.flightradar24.com/data/flights/tp1350xy');
  });
});
