/**
 * Reminders at the trip's local time (migration 20261216000000_reminders).
 * The trip is in India (UTC+05:30), so local times differ from the server's.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, trip: string;

/** Run the job as if it were this local time in Kolkata ("2026-12-02 09:45"). */
const runAt = (local: string) =>
  db.query(`select public.send_due_reminders(($1::timestamp at time zone 'Asia/Kolkata')) as n`, [local]).then((r) => Number(r.rows[0].n));
const received = async (kind: string, since: Date) =>
  (
    await db.query(
      `select n.user_id, n.body, n.data from public.notifications n where n.trip_id = $1 and n.kind = $2 and n.created_at >= $3 order by n.body, n.user_id`,
      [trip, kind, since],
    )
  ).rows;
const who = (rows: { user_id: string }[]) => rows.map((r) => ({ [ana]: 'ana', [ben]: 'ben', [cleo]: 'cleo' })[r.user_id]).sort();

beforeAll(async () => {
  db = await startDb('tripley_reminders');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  trip = await createTrip(db, ana, [ben, cleo], 'Goa');
  await as(db, ana, (q) => q(`update public.trips set timezone = 'Asia/Kolkata' where id = $1`, [trip]));
});

afterAll(async () => {
  await db?.end();
});

describe('the trip’s time zone', () => {
  it('only real time zones', async () => {
    await expect(as(db, ana, (q) => q(`update public.trips set timezone = 'Mars/Olympus' where id = $1`, [trip]))).rejects.toThrow(/Unknown time zone/);
    await expect(as(db, ana, (q) => q(`update public.trips set timezone = 'drop table x' where id = $1`, [trip]))).rejects.toThrow(/Unknown time zone|check constraint/);
  });

  it('members can’t change it; the organizer can', async () => {
    const r = await as(db, ben, (q) => q(`update public.trips set timezone = 'UTC' where id = $1`, [trip]));
    expect(r.rowCount).toBe(0);
  });
});

describe('plan stops', () => {
  let stop: string;

  beforeAll(async () => {
    stop = (await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at, place_name) values ($1, '2026-12-02', 'Spice farm', '10:00', 'Ponda') returning id`, [trip]))).rows[0].id;
    await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at) values ($1, '2026-12-02', 'Beach lunch', '13:00')`, [trip]));
    await as(db, cleo, (q) => q(`select public.set_itinerary_rsvp($1, 'not_going')`, [stop]));
  });

  it('the evening before, tomorrow’s plan goes to everyone', async () => {
    const t = new Date();
    expect(await runAt('2026-12-01 18:50')).toBe(0); // before 19:00
    expect(await runAt('2026-12-01 19:05')).toBe(3);
    const rows = await received('reminder_plan', t);
    expect(who(rows)).toEqual(['ana', 'ben', 'cleo']);
    expect(rows[0].body).toBe('Tomorrow: 10:00 Spice farm, 13:00 Beach lunch');
    expect(await runAt('2026-12-01 19:20')).toBe(0); // once
  });

  it('an hour before, to everyone except who said “Not going”', async () => {
    const t = new Date();
    expect(await runAt('2026-12-02 08:30')).toBe(0); // too early
    expect(await runAt('2026-12-02 09:15')).toBe(2);
    const rows = await received('reminder_stop', t);
    expect(who(rows)).toEqual(['ana', 'ben']);
    expect(rows[0].body).toBe('At 10:00: Spice farm · Ponda');
    expect(rows[0].data.item_id).toBe(stop);
    expect(await runAt('2026-12-02 09:30')).toBe(0); // not again
    expect(await runAt('2026-12-02 10:05')).toBe(0); // and not after it started
  });

  it('moving the stop later reminds again for the new time', async () => {
    await as(db, ana, (q) => q(`update public.itinerary_items set starts_at = '11:00' where id = $1`, [stop]));
    expect(await runAt('2026-12-02 10:15')).toBe(2);
  });
});

describe('bookings and documents', () => {
  let started: Date;
  beforeAll(async () => {
    started = new Date();
    // Ben's own flight, a train just for Cleo, a shared stay, and a booking from an email nobody has checked.
    await as(db, ben, (q) => q(`insert into public.trip_bookings (trip_id, kind, title, reference, start_day, start_time, private) values ($1, 'flight', 'AI 101 to Mumbai', 'PNR42', '2026-12-03', '09:00', true)`, [trip]));
    await as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, kind, title, start_day, start_time, traveller_ids) values ($1, 'train', 'Konkan Express', '2026-12-03', '09:30', $2)`, [trip, [cleo]]));
    await as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, kind, title, start_day, start_time, cancel_by) values ($1, 'stay', 'Casa Azul', '2026-12-03', '14:00', '2026-12-05')`, [trip]));
    await db.query(`insert into public.trip_bookings (trip_id, kind, title, start_day, start_time, needs_review, private, created_by) values ($1, 'flight', 'Unchecked', '2026-12-03', '09:15', true, true, $2)`, [trip, ana]);
    const path = `${trip}/visa-abc123.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('trip-docs', $1, $2, $3)`, [path, ana, JSON.stringify({ mimetype: 'application/pdf', size: 2048 })]);
    await as(db, ana, (q) => q(`insert into public.trip_documents (trip_id, name, path, mime, size_bytes, category, expires_on, private) values ($1, 'Visa', $2, 'application/pdf', 2048, 'visa', '2026-12-20', true)`, [trip, path]));
    await as(db, ana, (q) => q(`update public.trips set ends_on = '2026-12-31' where id = $1`, [trip]));
  });

  it('journeys three hours before, only to who they’re for; a private one only to its owner', async () => {
    const t = new Date();
    expect(await runAt('2026-12-03 06:35')).toBeGreaterThan(0);
    const rows = await received('reminder_booking', t);
    const travel = rows.filter((r) => !/Check-in|cancellation/.test(r.body));
    expect(travel.map((r) => [who([r])[0], r.body])).toEqual([
      ['ben', 'Flight at 09:00: AI 101 to Mumbai · ref PNR42'],
      ['cleo', 'Train at 09:30: Konkan Express'],
    ]);
    expect(rows.some((r) => r.body.includes('Unchecked'))).toBe(false);
  });

  it('check-in from 08:00 that day, to everyone; free cancellation two days ahead, to whoever booked it', async () => {
    const t = new Date();
    await runAt('2026-12-03 09:10');
    const rows = await received('reminder_booking', t);
    expect(who(rows.filter((r) => r.body.startsWith('Check-in today: Casa Azul from 14:00')))).toEqual(['ana', 'ben', 'cleo']);
    expect(rows.filter((r) => r.body.startsWith('Free cancellation')).map((r) => [who([r])[0], r.body])).toEqual([['ana', 'Free cancellation for Casa Azul ends 5 Dec.']]);
  });

  it('a document running out within 30 days, to whoever added it, saying it’s before the trip ends', async () => {
    // Sent with the 09:10 run above (from 09:00); not again.
    expect(await runAt('2026-12-03 09:40')).toBe(0);
    const rows = await received('reminder_document', started);
    expect(rows.map((r) => [who([r])[0], r.body])).toEqual([['ana', 'Visa expires on 20 Dec 2026, before the trip ends.']]);
  });
});

describe('who doesn’t get them', () => {
  it('people who turned reminders off', async () => {
    await db.query(`update public.profiles set notification_prefs = '{"reminders": false}' where id = $1`, [ben]);
    await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at) values ($1, '2026-12-04', 'Fort walk', '09:00')`, [trip]));
    const t = new Date();
    await runAt('2026-12-04 08:30');
    expect(who(await received('reminder_stop', t))).toEqual(['ana', 'cleo']);
  });

  it('trips without a time zone, or that have ended', async () => {
    const other = await createTrip(db, ana, [ben], 'No zone');
    await as(db, ana, (q) => q(`update public.trips set timezone = null where id = $1`, [other]));
    await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at) values ($1, '2026-12-05', 'Anything', '10:00')`, [other]));
    await as(db, ana, (q) => q(`update public.trips set ended_at = now() where id = $1`, [trip]));
    await as(db, ana, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at) values ($1, '2026-12-05', 'After the end', '10:00')`, [trip]).catch(() => undefined));
    expect(await runAt('2026-12-05 09:30')).toBe(0);
  });

  it('nobody can run the job or read its log', async () => {
    await expect(as(db, ana, (q) => q('select public.send_due_reminders()'))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select * from public.reminder_log'))).rejects.toThrow(/permission denied/);
  });
});
