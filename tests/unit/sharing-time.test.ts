import { describe, expect, it, vi } from 'vitest';

// state.ts reads the trip's dates through the API module (React Native) and saves with AsyncStorage.
vi.mock('@/lib/api', () => ({ isTripActive: (t: { ended_at: string | null }) => !t.ended_at }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));

import { sharingPlan, stillActive } from '../../src/location/state';
import { shareUntil, sharingExpired, sharingUntilLabel } from '../../src/lib/sharing-time';

// A fixed local time: 24 Nov 2026, 14:10 on this machine's clock.
const now = new Date(2026, 10, 24, 14, 10, 0);

describe('how long to share', () => {
  it('an hour, until tonight, or the whole trip', () => {
    expect(Date.parse(shareUntil('1h', now)!) - now.getTime()).toBe(60 * 60_000);
    const tonight = new Date(shareUntil('tonight', now)!);
    expect([tonight.getDate(), tonight.getHours(), tonight.getMinutes()]).toEqual([24, 23, 59]);
    expect(shareUntil('trip', now)).toBeNull();
  });

  it('"until tonight" late in the evening still gives at least half an hour', () => {
    const late = new Date(2026, 10, 24, 23, 45, 0);
    expect(Date.parse(shareUntil('tonight', late)!) - late.getTime()).toBe(30 * 60_000);
  });

  it('labels', () => {
    expect(sharingUntilLabel(null, now)).toBe('until the trip ends');
    expect(sharingUntilLabel(new Date(2026, 10, 24, 18, 40).toISOString(), now)).toBe('until 18:40');
    expect(sharingUntilLabel(new Date(2026, 10, 25, 9, 5).toISOString(), now)).toBe('until tomorrow 09:05');
  });

  it('expired or not', () => {
    expect(sharingExpired(null, now.getTime())).toBe(false);
    expect(sharingExpired(new Date(now.getTime() - 1000).toISOString(), now.getTime())).toBe(true);
    expect(sharingExpired(new Date(now.getTime() + 1000).toISOString(), now.getTime())).toBe(false);
  });
});

describe('which trips the phone shares with', () => {
  const trip = (id: string) => ({ id, name: id, ended_at: null, ends_on: null });
  const m = (id: string, on: boolean, until: string | null) => ({ trip_id: id, location_sharing: on, sharing_mode: 'live' as const, sharing_until: until, trip: trip(id) });

  it('only trips with sharing on and time left; the end time goes with it', () => {
    const later = new Date(now.getTime() + 3_600_000).toISOString();
    const earlier = new Date(now.getTime() - 60_000).toISOString();
    const plan = sharingPlan([m('a', true, later), m('b', true, earlier), m('c', false, null), m('d', true, null)], now.getTime());
    expect(plan.trips.map((t) => [t.id, t.until])).toEqual([
      ['a', later],
      ['d', null],
    ]);
  });

  it('the background task drops a trip once its time is up', () => {
    const soon = new Date(now.getTime() + 60_000).toISOString();
    const trips = [{ ...trip('a'), until: soon }, { ...trip('b'), until: null }];
    expect(stillActive(trips, now.getTime()).map((t) => t.id)).toEqual(['a', 'b']);
    expect(stillActive(trips, now.getTime() + 120_000).map((t) => t.id)).toEqual(['b']);
  });
});
