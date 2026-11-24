import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { buildCalendar, escapeText, fold } = createRequire(import.meta.url)('../../scripts/ics.cjs') as {
  buildCalendar: (events: Record<string, unknown>[], opts: { name: string; domain: string; origin: string; now?: Date }) => string;
  escapeText: (s: string) => string;
  fold: (line: string) => string;
};

const opts = { name: 'Tripley: my trips', domain: 'tripley.app', origin: 'https://tripley.app', now: new Date('2026-11-24T09:30:00Z') };
const T = 'a1b2c3d4-0000-4000-8000-000000000001';
const events = [
  { kind: 'trip', id: T, trip_id: T, trip_name: 'Lisbon', title: 'Lisbon', start_day: '2026-12-01', start_time: null, end_day: '2026-12-04', end_time: null, location: 'Lisbon, Portugal', notes: null, reference: null },
  { kind: 'booking', id: 'b1', trip_id: T, trip_name: 'Lisbon', title: 'TP1350', start_day: '2026-12-01', start_time: '08:05', end_day: '2026-12-01', end_time: '09:10', location: 'London LHR → Lisbon LIS', notes: null, reference: 'ABC123' },
  { kind: 'stop', id: 's1', trip_id: T, trip_name: 'Lisbon', title: 'Dinner; wine, fado', start_day: '2026-12-02', start_time: '20:00', end_day: '2026-12-02', end_time: null, location: null, notes: 'Line one\nLine two', reference: null },
];

describe('calendar files', () => {
  const ics = buildCalendar(events, opts);
  // Unfolded, as a calendar app reads it.
  const lines = ics.replace(/\r\n /g, '').split('\r\n');

  it('a calendar with one event per row, stable ids, CRLF line ends', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(3);
    expect(lines).toContain(`UID:trip-${T}@tripley.app`);
    expect(lines).toContain('UID:stop-s1@tripley.app');
    expect(lines).toContain('DTSTAMP:20261124T093000Z');
    expect(ics).not.toMatch(/[^\r]\n/);
  });

  it('the trip is all-day through its last day; timed events use local (floating) times', () => {
    expect(lines).toContain('DTSTART;VALUE=DATE:20261201');
    expect(lines).toContain('DTEND;VALUE=DATE:20261205');
    expect(lines).toContain('DTSTART:20261201T080500');
    expect(lines).toContain('DTEND:20261201T091000');
    // No end time: an hour long.
    expect(lines).toContain('DTSTART:20261202T200000');
    expect(lines).toContain('DTEND:20261202T210000');
  });

  it('text is escaped; the booking code and a link back are in the description', () => {
    expect(lines).toContain('SUMMARY:Dinner\\; wine\\, fado');
    expect(lines.find((l) => l.startsWith('DESCRIPTION:Lisbon'))).toContain('Booking code: ABC123');
    expect(lines).toContain('URL:https://tripley.app/trip/a1b2c3d4-0000-4000-8000-000000000001/plan/s1');
    expect(escapeText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });

  it('long lines fold at 75 octets without splitting a character', () => {
    const long = fold(`SUMMARY:${'é'.repeat(60)}`);
    const parts = long.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(Buffer.byteLength(p, 'utf8')).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(`SUMMARY:${'é'.repeat(60)}`);
  });

  it('timed stops and bookings carry a reminder; the all-day trip doesn’t', () => {
    expect(lines.filter((l) => l === 'BEGIN:VALARM')).toHaveLength(2);
    expect(lines).toContain('TRIGGER:-PT3H');
    expect(lines).toContain('TRIGGER:-PT1H');
    const trip = lines.slice(lines.indexOf(`UID:trip-${T}@tripley.app`), lines.indexOf('END:VEVENT'));
    expect(trip).not.toContain('BEGIN:VALARM');
    // Each alarm sits inside its event.
    const stop = lines.slice(lines.indexOf('UID:stop-s1@tripley.app'));
    expect(stop.indexOf('BEGIN:VALARM')).toBeLessThan(stop.indexOf('END:VEVENT'));
  });

  it('rows without a day are skipped; a calendar with nothing is still valid', () => {
    expect(buildCalendar([{ ...events[2], start_day: null }], opts)).not.toContain('BEGIN:VEVENT');
    expect(buildCalendar([], opts)).toContain('BEGIN:VCALENDAR');
  });
});
