/**
 * "Add to calendar" links (migration 20261209000000_calendar_feed).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb, YEAR } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, lisbon: string, rome: string;
type Event = { kind: string; title: string; trip_name: string; start_day: string; start_time: string | null; end_day: string; end_time: string | null; location: string | null; reference: string | null };

const link = (who: string, fn = 'my_calendar_link') => as(db, who, (q) => q(`select public.${fn}() as t`)).then((r) => r.rows[0].t as string);
const feed = (token: string, trip: string | null = null, who: string | null = null) =>
  as(db, who, (q) => q('select public.calendar_feed($1, $2) as f', [token, trip])).then((r) => r.rows[0].f as Event[]);

beforeAll(async () => {
  db = await startDb('tripley_calendar');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  lisbon = await createTrip(db, ana, [ben], 'Lisbon');
  rome = await createTrip(db, cleo, [], 'Rome');
  await db.query(`update public.trips set starts_on = '${YEAR}-12-01', ends_on = '${YEAR}-12-04', destination = 'Lisbon, Portugal' where id = $1`, [lisbon]);
  await db.query(`update public.trips set starts_on = '${YEAR + 1}-01-10', ends_on = '${YEAR + 1}-01-12' where id = $1`, [rome]);
  await as(db, ana, (q) =>
    q(`insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, place_name) values ($1, '${YEAR}-12-02', 'Oceanário', '10:00', '12:00', 'Oceanário de Lisboa')`, [lisbon]),
  );
  await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title) values ($1, '${YEAR}-12-03', 'Free day')`, [lisbon]));
  await as(db, ana, (q) =>
    q(`insert into public.trip_bookings (trip_id, kind, title, reference, start_day, start_time, end_day, end_time, from_place, to_place) values ($1, 'flight', 'TP1350', 'ABC123', '${YEAR}-12-01', '08:05', '${YEAR}-12-01', '09:10', 'London LHR', 'Lisbon LIS')`, [lisbon]),
  );
  await as(db, ben, (q) => q(`insert into public.trip_bookings (trip_id, kind, title, start_day, private) values ($1, 'stay', 'Ben''s secret hostel', '${YEAR}-12-01', true)`, [lisbon]));
  await as(db, cleo, (q) => q(`insert into public.itinerary_items (trip_id, day, title) values ($1, '${YEAR + 1}-01-10', 'Colosseum')`, [rome]));
});

afterAll(async () => {
  await db?.end();
});

describe('calendar links', () => {
  it('one link each, made on first use and the same after', async () => {
    const t = await link(ana);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(await link(ana)).toBe(t);
    expect(await link(ben)).not.toBe(t);
  });

  it('nobody reads anyone else’s link', async () => {
    const { rows } = await as(db, ben, (q) => q('select user_id from public.calendar_tokens'));
    expect(rows).toEqual([{ user_id: ben }]);
    await expect(as(db, null, (q) => q('select * from public.calendar_tokens'))).rejects.toThrow(/permission denied/);
  });

  it('signed out, the token alone gets the owner’s trips, stops and bookings', async () => {
    const events = await feed(await link(ana));
    expect(events.map((e) => `${e.kind}:${e.title}`)).toEqual(['trip:Lisbon', 'booking:TP1350', 'stop:Oceanário', 'stop:Free day']);
    expect(events.find((e) => e.title === 'Oceanário')).toMatchObject({ start_day: `${YEAR}-12-02`, start_time: '10:00', end_time: '12:00', location: 'Oceanário de Lisboa', trip_name: 'Lisbon' });
    expect(events.find((e) => e.title === 'TP1350')).toMatchObject({ start_time: '08:05', end_time: '09:10', location: 'London LHR → Lisbon LIS', reference: 'ABC123' });
    expect(events.find((e) => e.kind === 'trip')).toMatchObject({ start_day: `${YEAR}-12-01`, end_day: `${YEAR}-12-04`, location: 'Lisbon, Portugal' });
  });

  it('someone’s private booking is only in their own calendar', async () => {
    expect((await feed(await link(ana))).some((e) => e.title.includes('secret'))).toBe(false);
    expect((await feed(await link(ben))).some((e) => e.title.includes('secret'))).toBe(true);
  });

  it('only trips you are on now, and one trip on its own', async () => {
    expect((await feed(await link(cleo))).map((e) => e.title)).toEqual(['Rome', 'Colosseum']);
    expect(await feed(await link(ana), rome)).toEqual([]);
    expect((await feed(await link(ana), lisbon)).length).toBe(4);
    await db.query('delete from public.trip_members where trip_id = $1 and user_id = $2', [lisbon, ben]);
    expect(await feed(await link(ben))).toEqual([]);
  });

  it('a reset stops the old link; unknown or malformed tokens get nothing', async () => {
    const old = await link(ana);
    const fresh = await link(ana, 'reset_calendar_link');
    expect(fresh).not.toBe(old);
    expect(await feed(old)).toEqual([]);
    expect((await feed(fresh)).length).toBe(4);
    expect(await feed('0'.repeat(64))).toEqual([]);
    expect(await feed("x' or 1=1 --")).toEqual([]);
  });

  it('signed out can’t make links; deleting an account deletes its link', async () => {
    await expect(as(db, null, (q) => q('select public.my_calendar_link()'))).rejects.toThrow(/permission denied/);
    const t = await link(cleo);
    await db.query('update public.profiles set deleted_at = now() where id = $1', [cleo]);
    expect(await feed(t)).toEqual([]);
    expect((await db.query('select count(*)::int as n from public.calendar_tokens where user_id = $1', [cleo])).rows[0].n).toBe(0);
  });
});
