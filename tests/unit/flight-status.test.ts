import { describe, expect, it } from 'vitest';

import { AERODATABOX_URL, flightNumber, flightStatus, parseAeroDataBox, type FlightDeps, type FlightStatus } from '../../supabase/functions/_shared/flight.ts';
import { flightStatusDue } from '../../src/lib/documents';

const BOOKING = '3f1c2a4e-1111-4222-8333-444455556666';
// The shape AeroDataBox answers with (trimmed).
const ADB = [
  {
    number: 'TP 1350',
    status: 'Delayed',
    departure: { airport: { iata: 'LIS', name: 'Lisbon' }, scheduledTime: { utc: '2026-11-25 08:05Z', local: '2026-11-25 08:05+00:00' }, revisedTime: { local: '2026-11-25 08:40+00:00' }, terminal: '1', gate: '14' },
    arrival: { airport: { iata: 'OPO', name: 'Porto' }, scheduledTime: { local: '2026-11-25 09:10+00:00' }, predictedTime: { local: '2026-11-25 09:42+00:00' } },
  },
];

function deps(over: Partial<FlightDeps> = {}) {
  const calls: string[] = [];
  const sent: Record<string, string>[] = [];
  const writes: string[] = [];
  let cache: { data: FlightStatus; fetched_at: string } | null = null;
  const d: FlightDeps = {
    apiKey: 'test-key',
    now: () => new Date('2026-11-24T10:00:00Z'),
    userId: async () => 'user-1',
    loadBooking: async () => ({ kind: 'flight', title: 'TP1350 Lisbon → Porto', reference: 'ABC123', start_day: '2026-11-25' }),
    readCache: async () => cache,
    writeCache: async (flight, _d, data) => {
      writes.push(flight);
      cache = { data, fetched_at: data.fetched_at };
    },
    fetchJson: async (url, headers) => {
      calls.push(url);
      sent.push(headers);
      return { status: 200, json: ADB };
    },
    allow: () => true,
    ...over,
  };
  return { d, calls, sent, writes };
}
/** The provider answering with just a status code. */
const answering = (status: number) => deps({ fetchJson: async () => ({ status, json: null }) });

describe('flight numbers', () => {
  it('from the title or the code', () => {
    expect(flightNumber('TP1350 Lisbon → Porto')).toBe('TP1350');
    expect(flightNumber('Flight ba 2490 home')).toBe('BA2490');
    expect(flightNumber('U2 8123')).toBe('U28123');
    expect(flightNumber('Lisbon to Porto', 'EZY123')).toBe('EZY123');
    expect(flightNumber('Train to Porto', null)).toBeNull();
  });
});

describe('AeroDataBox answers', () => {
  it('the first leg: status, times (the latest given), terminal and gate', () => {
    expect(parseAeroDataBox(ADB, 'TP1350', '2026-11-24T10:00:00.000Z')).toEqual({
      flight: 'TP1350',
      status: 'Delayed',
      departure: { airport: 'LIS Lisbon', scheduled: '2026-11-25 08:05+00:00', expected: '2026-11-25 08:40+00:00', terminal: '1', gate: '14' },
      arrival: { airport: 'OPO Porto', scheduled: '2026-11-25 09:10+00:00', expected: '2026-11-25 09:42+00:00', terminal: null, gate: null },
      source: 'AeroDataBox',
      fetched_at: '2026-11-24T10:00:00.000Z',
    });
    expect(parseAeroDataBox([], 'TP1350', 'x')).toBeNull();
    expect(parseAeroDataBox({ message: 'nope' }, 'TP1350', 'x')).toBeNull();
  });
});

describe('the flight-status function', () => {
  it('without a key: not set up (and the app shows nothing)', async () => {
    const { d, calls } = deps({ apiKey: null });
    expect(await flightStatus('Bearer x', { booking_id: BOOKING }, d)).toEqual({ status: 200, body: { configured: false } });
    expect(calls).toEqual([]);
  });

  it('a flight you can see, two days ahead: asks API.Market once, then reuses it for 10 minutes', async () => {
    const { d, calls, sent } = deps();
    const first = await flightStatus('Bearer x', { booking_id: BOOKING }, d);
    expect(first.status).toBe(200);
    expect((first.body as { flight: FlightStatus }).flight.status).toBe('Delayed');
    expect(AERODATABOX_URL).toBe('https://prod.api.market/api/v1/aedbx/aerodatabox');
    expect(calls).toEqual(['https://prod.api.market/api/v1/aedbx/aerodatabox/flights/number/TP1350/2026-11-25?withAircraftImage=false&withLocation=false']);
    // The API.Market key header, and nothing for RapidAPI.
    expect(sent[0]).toEqual({ 'x-api-market-key': 'test-key', accept: 'application/json' });
    await flightStatus('Bearer x', { booking_id: BOOKING }, d);
    expect(calls).toHaveLength(1);
  });

  it('when the provider can’t answer: says so, and keeps nothing', async () => {
    const busy = answering(429);
    expect(await flightStatus('Bearer x', { booking_id: BOOKING }, busy.d)).toEqual({ status: 503, body: { code: 'PROVIDER_BUSY', message: 'Flight status is busy. Try again later.' } });
    const badKey = answering(401);
    expect(await flightStatus('Bearer x', { booking_id: BOOKING }, badKey.d)).toMatchObject({ status: 502, body: { code: 'PROVIDER' } });
    expect((await flightStatus('Bearer x', { booking_id: BOOKING }, answering(403).d)).status).toBe(502);
    const none = answering(204);
    expect(await flightStatus('Bearer x', { booking_id: BOOKING }, none.d)).toEqual({ status: 200, body: { configured: true, flight: null, reason: 'No live status found for TP1350 on that day.' } });
    expect([...busy.writes, ...badKey.writes, ...none.writes]).toEqual([]);
  });

  it('says why there’s nothing: too early, no flight number, unknown flight', async () => {
    const early = await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ loadBooking: async () => ({ kind: 'flight', title: 'TP1350', reference: null, start_day: '2026-12-20' }) }).d);
    expect((early.body as { reason: string }).reason).toMatch(/two days before/);
    const noNumber = await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ loadBooking: async () => ({ kind: 'flight', title: 'Home', reference: null, start_day: '2026-11-25' }) }).d);
    expect((noNumber.body as { reason: string }).reason).toMatch(/flight number/);
    const unknown = await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ fetchJson: async () => ({ status: 204, json: null }) }).d);
    expect((unknown.body as { reason: string }).reason).toMatch(/No live status/);
  });

  it('refuses what it should', async () => {
    expect((await flightStatus(null, { booking_id: BOOKING }, deps().d)).status).toBe(401);
    expect((await flightStatus('Bearer x', { booking_id: 'nope' }, deps().d)).status).toBe(400);
    expect((await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ loadBooking: async () => null }).d)).status).toBe(404);
    expect((await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ loadBooking: async () => ({ kind: 'train', title: 'TP1350', reference: null, start_day: '2026-11-25' }) }).d)).status).toBe(404);
    expect((await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ allow: () => false }).d)).status).toBe(429);
    expect((await flightStatus('Bearer x', { booking_id: BOOKING }, deps({ fetchJson: async () => ({ status: 500, json: null }) }).d)).status).toBe(502);
  });

  it('a probe only says whether it’s set up', async () => {
    expect(await flightStatus(null, { probe: true }, deps().d)).toEqual({ status: 200, body: { configured: true, flight: null } });
  });
});

describe('when the app offers it', () => {
  it('from two days before until the day after', () => {
    expect(flightStatusDue('2026-11-26', '2026-11-24')).toBe(true);
    expect(flightStatusDue('2026-11-27', '2026-11-24')).toBe(false);
    expect(flightStatusDue('2026-11-23', '2026-11-24')).toBe(true);
    expect(flightStatusDue('2026-11-22', '2026-11-24')).toBe(false);
    expect(flightStatusDue(null, '2026-11-24')).toBe(false);
  });
});
