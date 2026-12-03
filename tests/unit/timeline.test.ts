/** The day's plan as a timeline (src/lib/timeline.ts). */
import { describe, expect, it } from 'vitest';

import { dayTimeline, formatMinutes, localNow } from '../../src/lib/timeline';

const stop = (id: string, starts_at: string | null, ends_at: string | null = null) => ({ id, day: '2026-12-03', starts_at, ends_at });
const at = (minutes: number) => ({ day: '2026-12-03', minutes });

describe('the day as a timeline', () => {
  const items = [
    stop('breakfast', '08:00:00', '09:00:00'),
    stop('museum', '10:00:00', '12:30:00'),
    stop('lunch', '13:00:00'), // no end: an hour assumed
    stop('anytime', null),
    stop('dinner', '20:00:00', '22:00:00'),
  ];

  it('at 11:00: breakfast done, the museum on now, lunch next in 2 h', () => {
    const tl = dayTimeline(items, '2026-12-03', at(11 * 60));
    expect(tl.get('breakfast')).toMatchObject({ state: 'done' });
    expect(tl.get('museum')).toMatchObject({ state: 'now', startsIn: null });
    expect(tl.get('lunch')).toMatchObject({ state: 'next', startsIn: 120 });
    expect(tl.get('anytime')).toMatchObject({ state: null });
    expect(tl.get('dinner')).toMatchObject({ state: null });
  });

  it('a stop with no end time counts as an hour; only one stop is “next”', () => {
    const tl = dayTimeline(items, '2026-12-03', at(14 * 60 + 5));
    expect(tl.get('lunch')!.state).toBe('done');
    expect(tl.get('dinner')).toMatchObject({ state: 'next', startsIn: 355 });
    expect([...tl.values()].filter((e) => e.state === 'next')).toHaveLength(1);
  });

  it('another day: no states, but free time still shows', () => {
    const tl = dayTimeline(items, '2026-12-03', { day: '2026-12-02', minutes: 600 });
    expect([...tl.values()].every((e) => e.state === null)).toBe(true);
    expect(tl.get('museum')!.freeBefore).toBe(60);
    // 30 minutes between the museum and lunch is too short to mention.
    expect(tl.get('lunch')!.freeBefore).toBeNull();
    // Not after a stop with no time, nor after one with no end.
    expect(tl.get('dinner')!.freeBefore).toBeNull();
  });

  it('a stop running past midnight is on now late in the evening', () => {
    const tl = dayTimeline([stop('party', '22:00:00', '01:00:00')], '2026-12-03', at(23 * 60 + 30));
    expect(tl.get('party')!.state).toBe('now');
  });

  it('“now” is read in the trip’s time zone', () => {
    const t = Date.parse('2026-12-03T23:30:00Z');
    expect(localNow('Asia/Tokyo', t)).toEqual({ day: '2026-12-04', minutes: 8 * 60 + 30 });
    expect(localNow('America/New_York', t)).toEqual({ day: '2026-12-03', minutes: 18 * 60 + 30 });
    // An unknown zone falls back to the device's clock rather than failing.
    expect(localNow('Not/AZone', t).day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('writes durations plainly', () => {
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(150)).toBe('2 h 30 min');
  });
});
