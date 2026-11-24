/**
 * Location sharing is opt-in and time-limited (migration 20261211000000_location_optin).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, trip: string;

const member = (who: string) =>
  db.query('select location_sharing, sharing_until from public.trip_members where trip_id = $1 and user_id = $2', [trip, who]).then((r) => r.rows[0]);
const setSharing = (who: string, patch: string, params: unknown[] = []) =>
  as(db, who, (q) => q(`update public.trip_members set ${patch} where trip_id = $1 and user_id = $2`, [trip, who, ...params]));
const upload = (who: string, lat = 38.712345, lng = -9.139876) =>
  as(db, who, (q) =>
    q(
      `insert into public.member_locations (trip_id, user_id, lat, lng) values ($1, $2, $3, $4)
       on conflict (trip_id, user_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now()`,
      [trip, who, lat, lng],
    ),
  );
const seenBy = (who: string) => as(db, who, (q) => q('select user_id, lat, lng from public.member_locations where trip_id = $1', [trip])).then((r) => r.rows);

beforeAll(async () => {
  db = await startDb('tripley_location_optin');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  trip = await createTrip(db, ana, [ben], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('opt-in', () => {
  it('nobody shares until they choose to: the organizer and people who join', async () => {
    expect((await member(ana)).location_sharing).toBe(false);
    expect((await member(ben)).location_sharing).toBe(false);
    await expect(upload(ben)).rejects.toThrow(/row-level security/);
  });

  it('turning it on for the whole trip lets you share, stored to about 11 m', async () => {
    await setSharing(ben, 'location_sharing = true');
    await upload(ben);
    const rows = await seenBy(ana);
    expect(rows).toEqual([{ user_id: ben, lat: 38.7123, lng: -9.1399 }]);
  });
});

describe('a time limit', () => {
  it('sharing for an hour keeps the end time; a time in the past is refused', async () => {
    await setSharing(ben, `sharing_until = now() + interval '1 hour'`);
    expect((await member(ben)).sharing_until).not.toBeNull();
    await expect(setSharing(ben, `sharing_until = now() - interval '1 minute'`)).rejects.toThrow(/future/);
  });

  it('once it has passed: no more updates, and the others no longer see you', async () => {
    // As if the hour had passed: set directly, skipping the guard (which refuses past times).
    await db.query('begin');
    await db.query(`set local session_replication_role = replica`);
    await db.query(`update public.trip_members set sharing_until = now() - interval '1 second' where trip_id = $1 and user_id = $2`, [trip, ben]);
    await db.query('commit');
    await expect(upload(ben, 38.7, -9.1)).rejects.toThrow(/row-level security/);
    expect(await seenBy(ana)).toEqual([]);
  });

  it('the job turns it off, deletes the position and tells you, once', async () => {
    const n = await db.query('select public.expire_location_sharing() as n');
    expect(n.rows[0].n).toBe(1);
    expect(await member(ben)).toEqual({ location_sharing: false, sharing_until: null });
    expect((await db.query('select count(*)::int as n from public.member_locations where trip_id = $1', [trip])).rows[0].n).toBe(0);
    const told = await db.query(`select body, data from public.notifications where user_id = $1 and kind = 'sharing_stopped'`, [ben]);
    expect(told.rows).toHaveLength(1);
    expect(told.rows[0].data).toEqual({ trip_id: trip });
    expect((await db.query('select public.expire_location_sharing() as n')).rows[0].n).toBe(0);
  });

  it('turning sharing off clears its end time', async () => {
    await setSharing(ana, `location_sharing = true, sharing_until = now() + interval '3 hours'`);
    await setSharing(ana, 'location_sharing = false');
    expect(await member(ana)).toEqual({ location_sharing: false, sharing_until: null });
  });

  it('only you set your own sharing', async () => {
    const r = await as(db, ana, (q) => q(`update public.trip_members set location_sharing = true where trip_id = $1 and user_id = $2`, [trip, ben]));
    expect(r.rowCount).toBe(0);
    expect((await member(ben)).location_sharing).toBe(false);
  });
});
