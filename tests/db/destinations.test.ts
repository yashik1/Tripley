/**
 * Comparing destinations (20261223000000_destination_compare.sql): a ranked
 * "Where to?" poll of places with map points, and each person's own
 * estimates for them, which only they can change and only people on the
 * trip can read.
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string; // organizer
let ben: string;
let cleo: string; // not on the trip
let trip: string;
let poll: string;
const opt: Record<string, string> = {};

const places = [
  { label: 'Lisbon', lat: 38.72, lng: -9.14 },
  { label: 'Porto', lat: 41.15, lng: -8.61 },
  { label: 'Somewhere else', lat: 999, lng: 0 }, // not a real point: kept without one
];
const createDestinationPoll = (who: string, p: unknown, tripId = trip) =>
  as(db, who, (q) => q('select public.create_destination_poll($1, $2, $3::jsonb) as id', [tripId, 'Where to in May?', JSON.stringify(p)])).then((r) => r.rows[0].id as string);
const estimate = (who: string | null, option: string, travel: number | null, night: number | null, day: number | null, hours: number | null = null, note: string | null = null) =>
  as(db, who, (q) => q('select public.set_destination_estimate($1, $2, $3, $4, $5, $6)', [option, travel, night, day, hours, note]));
const estimates = (who: string | null) => as(db, who, (q) => q('select * from public.destination_estimates order by user_id')).then((r) => r.rows);

beforeAll(async () => {
  db = await startDb('tripley_destinations');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  trip = await createTrip(db, ana, [ben]);
});

afterAll(async () => {
  await db?.end();
});

describe('a “Where to?” poll', () => {
  it('is ranked, of kind destination, with each real map point', async () => {
    poll = await createDestinationPoll(ana, places);
    const p = (await db.query('select kind, ranked, question, count_rule from public.trip_polls where id = $1', [poll])).rows[0];
    expect(p).toEqual({ kind: 'destination', ranked: true, question: 'Where to in May?', count_rule: 'points' });
    const options = (await db.query('select id, label, position, lat, lng from public.poll_options where poll_id = $1 order by position', [poll])).rows;
    expect(options.map((o) => [o.label, o.position, o.lat, o.lng])).toEqual([
      ['Lisbon', 0, 38.72, -9.14],
      ['Porto', 1, 41.15, -8.61],
      ['Somewhere else', 2, null, null],
    ]);
    for (const o of options) opt[o.label] = o.id;
  });

  it('has the same checks as any poll', async () => {
    await expect(createDestinationPoll(ana, [{ label: 'Only one' }])).rejects.toThrow(/2 to 8 different/);
    await expect(createDestinationPoll(ana, { label: 'not a list' })).rejects.toThrow(/2 to 8 different/);
    await expect(createDestinationPoll(ana, [{ label: 'Rome' }, { name: 'no label' }])).rejects.toThrow(/2 to 8 different/);
    await expect(createDestinationPoll(cleo, places)).rejects.toThrow(/not in this trip/);
    // Other polls stay general.
    const general = await as(db, ana, (q) => q(`select public.create_poll($1, 'Dinner?', array['Fish', 'Pizza']) as id`, [trip])).then((r) => r.rows[0].id);
    expect((await db.query('select kind from public.trip_polls where id = $1', [general])).rows[0].kind).toBe('general');
  });

  it('counts votes by the rule chosen when it starts: points, or most first choices', async () => {
    const firsts = await as(db, ana, (q) =>
      q(`select public.create_destination_poll($1, 'Where in June?', $2::jsonb, null, true, 'firsts') as id`, [trip, JSON.stringify(places.slice(0, 2))]),
    ).then((r) => r.rows[0].id);
    expect((await db.query('select count_rule from public.trip_polls where id = $1', [firsts])).rows[0].count_rule).toBe('firsts');
    await expect(
      as(db, ana, (q) => q(`select public.create_destination_poll($1, 'Where?', $2::jsonb, null, true, 'loudest')`, [trip, JSON.stringify(places.slice(0, 2))])),
    ).rejects.toThrow(/how the votes are counted/);
    // It can't be changed afterwards.
    await expect(as(db, ana, (q) => q(`update public.trip_polls set count_rule = 'points' where id = $1`, [firsts]))).rejects.toThrow(/permission denied/);
    await db.query('delete from public.trip_polls where id = $1', [firsts]);
  });

  it('nobody writes polls, options or map points directly', async () => {
    await expect(as(db, ana, (q) => q('update public.poll_options set lat = 0, lng = 0 where id = $1', [opt.Porto]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q(`update public.trip_polls set kind = 'general' where id = $1`, [poll]))).rejects.toThrow(/permission denied/);
  });
});

describe('estimates', () => {
  it('yours, in the trip’s currency, changed by saving again and removed when empty', async () => {
    await estimate(ben, opt.Lisbon, 12000, 8000, 6000, 2.5, '  Flights from Bristol, May  ');
    let rows = await estimates(ana);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ option_id: opt.Lisbon, trip_id: trip, user_id: ben, currency: 'EUR', travel_minor: '12000', night_minor: '8000', day_minor: '6000', travel_hours: '2.5', note: 'Flights from Bristol, May' });

    await estimate(ben, opt.Lisbon, 15000, null, null);
    rows = await estimates(ben);
    expect(rows[0]).toMatchObject({ travel_minor: '15000', night_minor: null, travel_hours: null, note: null });

    await estimate(ben, opt.Lisbon, null, null, null, null, '   ');
    expect(await estimates(ben)).toHaveLength(0);
  });

  it('each person has their own', async () => {
    await estimate(ana, opt.Porto, 9000, 7000, 5000);
    await estimate(ben, opt.Porto, 11000, 6000, 4000);
    const rows = await estimates(ben);
    expect(rows.map((r) => r.user_id).sort()).toEqual([ana, ben].sort());
  });

  it('checked: amounts, hours, polls of other kinds', async () => {
    await expect(estimate(ben, opt.Porto, -1, null, null)).rejects.toThrow(/0 or more/);
    await expect(estimate(ben, opt.Porto, null, null, null, 100)).rejects.toThrow(/72 hours/);
    const general = (await db.query(`select o.id from public.poll_options o join public.trip_polls p on p.id = o.poll_id where p.kind = 'general' limit 1`)).rows[0].id;
    await expect(estimate(ben, general, 100, null, null)).rejects.toThrow(/Where to/);
  });

  it('only people on the trip read or add them; nobody writes the table directly', async () => {
    expect(await estimates(cleo)).toEqual([]);
    await expect(estimates(null)).rejects.toThrow(/permission denied/);
    await expect(estimate(cleo, opt.Porto, 100, null, null)).rejects.toThrow(/not in this trip/);
    await expect(estimate(null, opt.Porto, 100, null, null)).rejects.toThrow(/permission denied/);
    await expect(
      as(db, ben, (q) => q(`insert into public.destination_estimates (option_id, trip_id, user_id, currency, travel_minor) values ($1, $2, $3, 'EUR', 1)`, [opt.Lisbon, trip, ben])),
    ).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('delete from public.destination_estimates where user_id = $1', [ben]))).rejects.toThrow(/permission denied/);
  });

  it('go when you leave the trip, or the place is taken off the poll', async () => {
    await db.query('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, ben]);
    expect((await estimates(ana)).map((r) => r.user_id)).toEqual([ana]);
    await db.query('delete from public.poll_options where id = $1', [opt.Porto]);
    expect(await estimates(ana)).toEqual([]);
  });

  it('not after the trip has ended', async () => {
    await db.query(`update public.trips set ended_at = now() where id = $1`, [trip]);
    await expect(estimate(ana, opt.Lisbon, 100, null, null)).rejects.toThrow(/ended/);
  });
});
