import { describe, expect, it } from 'vitest';

import { groupTrips, isArchived } from '../../src/lib/trip-status';

type T = { id: string; created_at: string; starts_on: string | null; ends_on: string | null; ended_at: string | null; mine?: { archived_at: string | null }[] };
const trip = (id: string, starts_on: string | null, ends_on: string | null, extra: Partial<T> = {}): T => ({
  id,
  created_at: `2026-11-${String(Number(id.replace(/\D/g, '')) || 1).padStart(2, '0')}T10:00:00Z`,
  starts_on,
  ends_on,
  ended_at: null,
  ...extra,
});

describe('My Trips in sections', () => {
  const today = '2026-11-24';
  const trips = [
    trip('t1', '2026-12-10', '2026-12-12'),
    trip('t2', '2026-11-23', '2026-11-26'), // on now
    trip('t3', null, null), // planning
    trip('t4', '2026-10-01', '2026-10-05'), // past
    trip('t5', '2026-09-01', '2026-09-03'), // older past
    trip('t6', '2026-12-01', '2026-12-03', { mine: [{ archived_at: '2026-11-20T00:00:00Z' }] }),
    trip('t7', '2026-12-20', '2026-12-22', { ended_at: '2026-11-22T00:00:00Z' }), // ended early: past
    trip('t8', null, null),
  ];

  it('on now and upcoming soonest first; planning newest first; past most recent first; archived apart', () => {
    const g = groupTrips(trips, today);
    expect(g.onNow.map((t) => t.id)).toEqual(['t2', 't1']);
    expect(g.planning.map((t) => t.id)).toEqual(['t8', 't3']);
    expect(g.past.map((t) => t.id)).toEqual(['t7', 't4', 't5']);
    expect(g.archived.map((t) => t.id)).toEqual(['t6']);
  });

  it('the featured trip isn’t listed again; an archived one is only under Archived', () => {
    const g = groupTrips(trips, today, 't2');
    expect(g.onNow.map((t) => t.id)).toEqual(['t1']);
    expect(isArchived(trips[5])).toBe(true);
    expect(isArchived(trips[0])).toBe(false);
    expect(groupTrips([trip('a', null, null, { mine: [] })], today).planning).toHaveLength(1);
  });
});
