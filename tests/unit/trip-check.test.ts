/** The trip check without AI (src/lib/trip-check.ts). */
import { describe, expect, it } from 'vitest';

import { tripCheck } from '../../src/lib/trip-check';

const base = {
  trip: { starts_on: '2027-05-01', ends_on: '2027-05-04', destination: 'Lisbon, Portugal' },
  today: '2027-04-20',
  items: [] as { id: string; day: string; title: string; starts_at: string | null; ends_at: string | null }[],
  bookings: [] as { kind: string; start_day: string | null; end_day: string | null; needs_review?: boolean }[],
  money: { budget: null as number | null, spent: 0, paceOver: null as number | null },
  formatMoney: (m: number) => `€${(m / 100).toFixed(2)}`,
  dayLabel: (d: string) => d.slice(5),
};
const stop = (id: string, day: string, title: string, starts_at: string | null = null, ends_at: string | null = null) => ({ id, day, title, starts_at, ends_at });

describe('trip check', () => {
  it('nothing decided yet: the destination and the dates', () => {
    const c = tripCheck({ ...base, trip: { starts_on: null, ends_on: null, destination: '  ' } });
    expect(c.phase).toBe('undated');
    expect(c.items.map((i) => [i.key, i.to])).toEqual([['destination', 'polls'], ['dates', 'dates']]);
  });

  it('days with nothing planned and nights with no stay booked', () => {
    const c = tripCheck({
      ...base,
      items: [stop('a', '2027-05-01', 'Arrive'), stop('b', '2027-05-03', 'Sintra')],
      // Covers the nights of 1 and 2 May; one waiting to be checked doesn't count.
      bookings: [{ kind: 'stay', start_day: '2027-05-01', end_day: '2027-05-03' }, { kind: 'stay', start_day: '2027-05-03', end_day: '2027-05-04', needs_review: true }, { kind: 'flight', start_day: '2027-05-03', end_day: null }],
    });
    expect(c.phase).toBe('before');
    expect(c.items).toEqual([
      { key: 'empty_days', title: '2 days with nothing planned', detail: '05-02 and 05-04', to: 'plan' },
      { key: 'nights', title: '1 night without a place to stay', detail: '05-03: no stay booked that you can see.', to: 'bookings' },
    ]);
  });

  it('a stay with no end day covers its first night; during the trip only what’s to come counts', () => {
    const c = tripCheck({
      ...base,
      today: '2027-05-03',
      items: [stop('a', '2027-05-03', 'Sintra'), stop('b', '2027-05-04', 'Leave')],
      bookings: [{ kind: 'stay', start_day: '2027-05-03', end_day: null }],
    });
    expect(c.phase).toBe('during');
    expect(c.items).toEqual([]);
  });

  it('overlapping stops to come, and many empty days listed briefly', () => {
    const c = tripCheck({
      ...base,
      trip: { ...base.trip, ends_on: '2027-05-10' },
      items: [stop('a', '2027-05-01', 'Castle', '10:00', '12:00'), stop('b', '2027-05-01', 'Tram 28', '11:00', '11:30')],
      bookings: [{ kind: 'stay', start_day: '2027-05-01', end_day: '2027-05-10' }],
    });
    expect(c.items.find((i) => i.key === 'empty_days')?.detail).toBe('05-02, 05-03, 05-04 and 6 more');
    expect(c.items.find((i) => i.key === 'clashes')).toEqual({ key: 'clashes', title: '2 stops overlap', detail: '05-01: Castle and Tram 28', to: 'plan' });
  });

  it('money: used up, or heading over at the pace so far', () => {
    const used = tripCheck({ ...base, money: { budget: 100000, spent: 100500, paceOver: 20000 } });
    expect(used.items.filter((i) => i.key === 'budget')).toEqual([{ key: 'budget', title: 'The budget is used up', detail: '€1005.00 spent of €1000.00.', to: 'bills' }]);
    const over = tripCheck({ ...base, money: { budget: 100000, spent: 60000, paceOver: 1000 } });
    expect(over.items.find((i) => i.key === 'budget')?.detail).toBe('At the pace so far, about €10.00 over.');
    expect(tripCheck({ ...base, money: { budget: null, spent: 60000, paceOver: null } }).items.some((i) => i.key === 'budget')).toBe(false);
  });

  it('after the trip: nothing to sort out here', () => {
    expect(tripCheck({ ...base, today: '2027-05-05' })).toEqual({ phase: 'after', items: [] });
  });
});
