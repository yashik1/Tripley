/**
 * Forward booking emails (migration 20261210000000_email_bookings): a private
 * address per person per trip, what the email-booking function may do when
 * an email arrives, and the private booking and PDF it saves.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb, YEAR } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, lisbon: string, rome: string;
type Claim = { status: string; trip_id?: string; user_id?: string; context?: string; first?: boolean };

const inbox = (who: string, trip: string, fn = 'my_trip_inbox') => as(db, who, (q) => q(`select public.${fn}($1) as t`, [trip])).then((r) => r.rows[0].t as string);
let m = 0;
const claim = (token: string, message = `<msg-${++m}@mail.example>`, limit = 20) =>
  as(db, 'service_role', (q) => q('select public.email_inbox_claim($1, $2, $3) as c', [token, message, limit])).then((r) => r.rows[0].c as Claim);
const flight = { kind: 'flight', title: 'TP1350 Lisbon → Porto', provider: 'TAP', reference: 'ABC123', start_day: `${YEAR}-12-01`, start_time: '08:05', end_day: `${YEAR}-12-01`, end_time: '09:10', from_place: 'Lisbon LIS', to_place: 'Porto OPO', address: null, notes: 'Seat 14A' };
const save = (user: string, trip: string, booking: unknown, doc: string | null = null) =>
  as(db, 'service_role', (q) => q('select public.save_email_booking($1, $2, $3, $4, $5, $6) as r', [user, trip, JSON.stringify(booking), doc, doc ? 'TP1350.pdf' : null, doc ? 2048 : null])).then(
    (r) => r.rows[0].r as { booking_id: string; document: boolean },
  );

beforeAll(async () => {
  db = await startDb('tripley_email_bookings');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  lisbon = await createTrip(db, ana, [ben], 'Lisbon');
  rome = await createTrip(db, cleo, [], 'Rome');
  await db.query(`update public.trips set starts_on = '${YEAR}-12-01', ends_on = '${YEAR}-12-04', destination = 'Lisbon, Portugal' where id = $1`, [lisbon]);
});

afterAll(async () => {
  await db?.end();
});

describe('addresses', () => {
  it('one per person per trip, made on first use and the same after', async () => {
    const a = await inbox(ana, lisbon);
    // 128 random bits as 26 lowercase base32 characters, so Postmark's address stays within 64.
    expect(a).toMatch(/^[a-z2-7]{26}$/);
    expect(await inbox(ana, lisbon)).toBe(a);
    expect(await inbox(ben, lisbon)).not.toBe(a);
  });

  it('an address made before the longer tokens still receives', async () => {
    const old = 'abcdef0123456789abcdef01';
    await db.query(`insert into public.trip_inboxes (trip_id, user_id, token) values ($1, $2, $3)`, [rome, cleo, old]);
    expect((await claim(old, 'old-format-1')).status).toBe('ok');
    expect((await claim('0'.repeat(31), 'bad-length')).status).toBe('unknown');
    expect((await claim('a'.repeat(32), 'old-32-hex')).status).toBe('unknown');
  });

  it('tokens use the whole alphabet and never repeat', async () => {
    const rows = (await db.query(`select public.new_inbox_token() as t from generate_series(1, 400)`)).rows.map((r) => r.t as string);
    expect(new Set(rows).size).toBe(400);
    expect(rows.every((t) => /^[a-z2-7]{26}$/.test(t))).toBe(true);
    // The first 25 characters carry 5 random bits each: all 32 letters turn up.
    expect(new Set(rows.flatMap((t) => [...t.slice(0, 25)])).size).toBe(32);
    // The last carries 3 bits and 2 zeros: only a, e, i, m, q, u, y, 4.
    expect(new Set(rows.map((t) => t[25])).size).toBeLessThanOrEqual(8);
    expect(rows.every((t) => 'aeimquy4'.includes(t[25]))).toBe(true);
  });

  it('only for trips you are on; nobody reads the table', async () => {
    await expect(inbox(ana, rome)).rejects.toThrow(/Only people on the trip/);
    await expect(as(db, ana, (q) => q('select * from public.trip_inboxes'))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q('select public.my_trip_inbox($1)', [lisbon]))).rejects.toThrow(/permission denied/);
  });

  it('the app can’t claim emails or save bookings for someone', async () => {
    await expect(as(db, ana, (q) => q('select public.email_inbox_claim($1, $2, 20)', ['0'.repeat(24), 'x']))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select public.save_email_booking($1, $2, $3)', [ben, lisbon, '{}']))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select public.email_booking_failed($1, $2, $3)', [ben, lisbon, 'hi']))).rejects.toThrow(/permission denied/);
  });
});

describe('an email arrives', () => {
  it('a known address: whose it is, and the trip’s place and dates for the AI', async () => {
    expect(await claim(await inbox(ana, lisbon))).toEqual({ status: 'ok', trip_id: lisbon, user_id: ana, context: `Lisbon, Portugal, ${YEAR}-12-01 to ${YEAR}-12-04` });
  });

  it('an unknown or malformed address gets nothing', async () => {
    expect(await claim('f'.repeat(24))).toEqual({ status: 'unknown' });
    expect(await claim('not-a-token')).toEqual({ status: 'unknown' });
  });

  it('the same email delivered twice is handled once', async () => {
    const token = await inbox(ana, lisbon);
    expect((await claim(token, '<same@mail.example>')).status).toBe('ok');
    expect((await claim(token, '<same@mail.example>')).status).toBe('duplicate');
  });

  it('a replaced address stops working', async () => {
    const old = await inbox(ben, lisbon);
    const fresh = await inbox(ben, lisbon, 'reset_trip_inbox');
    expect(fresh).not.toBe(old);
    expect((await claim(old)).status).toBe('unknown');
    expect((await claim(fresh)).status).toBe('ok');
  });

  it('a daily limit; only the first email over it says so', async () => {
    const dan = await createUser(db, 'Dan');
    const trip = await createTrip(db, dan, [], 'Busy');
    const token = await inbox(dan, trip);
    for (let i = 0; i < 3; i += 1) expect((await claim(token, undefined, 3)).status).toBe('ok');
    expect(await claim(token, undefined, 3)).toMatchObject({ status: 'too_many', first: true, user_id: dan });
    expect(await claim(token, undefined, 3)).toMatchObject({ status: 'too_many', first: false });
  });

  it('an ended trip says so', async () => {
    const eve = await createUser(db, 'Eve');
    const trip = await createTrip(db, eve, [], 'Done');
    const token = await inbox(eve, trip);
    await db.query(`update public.trips set ended_at = now() where id = $1`, [trip]);
    expect(await claim(token)).toMatchObject({ status: 'trip_closed', user_id: eve });
  });

  it('leaving the trip removes your address', async () => {
    const fay = await createUser(db, 'Fay');
    const trip = await createTrip(db, ana, [fay], 'Leaving');
    const token = await inbox(fay, trip);
    await db.query('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, fay]);
    expect((await claim(token)).status).toBe('unknown');
    expect((await db.query('select 1 from public.trip_inboxes where user_id = $1', [fay])).rowCount).toBe(0);
  });

  it('reads from email count against the same monthly allowance', async () => {
    const request = '00000000-0000-4000-8000-00000000e001';
    const r = await as(db, 'service_role', (q) => q('select public.reserve_ai_scan($1, $2, $3, $4, 60, 100) as r', [ana, request, lisbon, `${lisbon}/email-${request}`]));
    expect(r.rows[0].r.status).toBe('reserved');
    const bad = await as(db, 'service_role', (q) => q('select public.reserve_ai_scan($1, $2, $3, $4, 60, 100) as r', [ana, request.replace('e001', 'e002'), lisbon, `${lisbon}/email-nope`]));
    expect(bad.rows[0].r.status).toBe('bad_request');
  });
});

describe('what was read is saved', () => {
  it('a private booking for that person, from email, with a notification', async () => {
    const { booking_id, document } = await save(ana, lisbon, flight);
    expect(document).toBe(false);
    const b = (await db.query('select * from public.trip_bookings where id = $1', [booking_id])).rows[0];
    expect(b).toMatchObject({ kind: 'flight', title: 'TP1350 Lisbon → Porto', reference: 'ABC123', private: true, source: 'email', needs_review: true, created_by: ana, notes: 'Seat 14A' });
    const n = (await db.query(`select kind, body, data from public.notifications where user_id = $1 and kind = 'booking_from_email'`, [ana])).rows[0];
    expect(n.body).toContain('Read from your email: "TP1350 Lisbon → Porto". Check the details and save it');
    expect(n.data).toEqual({ trip_id: lisbon, booking_id });
    // Ben, on the same trip, doesn't see it; Ana can't share it before she has checked it.
    expect((await as(db, ben, (q) => q('select 1 from public.trip_bookings where id = $1', [booking_id]))).rowCount).toBe(0);
    await expect(as(db, ana, (q) => q('update public.trip_bookings set private = false where id = $1', [booking_id]))).rejects.toThrow(/Check the booking before you share it/);
    await as(db, ana, (q) => q('update public.trip_bookings set needs_review = false where id = $1', [booking_id]));
    await expect(as(db, ana, (q) => q('update public.trip_bookings set needs_review = true where id = $1', [booking_id]))).rejects.toThrow(/stays checked/);
    await as(db, ana, (q) => q('update public.trip_bookings set private = false where id = $1', [booking_id]));
    expect((await as(db, ben, (q) => q('select source from public.trip_bookings where id = $1', [booking_id]))).rows).toEqual([{ source: 'email' }]);
  });

  it('the PDF becomes the booking’s private document, owned by that person', async () => {
    const path = `${lisbon}/email-00000000-0000-4000-8000-00000000d001.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('trip-docs', $1, null, $2)`, [path, JSON.stringify({ mimetype: 'application/pdf', size: 2048 })]);
    const { booking_id, document } = await save(ana, lisbon, flight, path);
    expect(document).toBe(true);
    const d = (await db.query('select booking_id, private, uploaded_by, size_bytes, name from public.trip_documents where path = $1', [path])).rows[0];
    expect(d).toEqual({ booking_id, private: true, uploaded_by: ana, size_bytes: 2048, name: 'TP1350.pdf' });
    expect((await db.query('select owner from storage.objects where name = $1', [path])).rows[0].owner).toBe(ana);
    // Ana can open the file; Ben can't.
    expect((await as(db, ana, (q) => q('select 1 from storage.objects where name = $1', [path]))).rowCount).toBe(1);
    expect((await as(db, ben, (q) => q('select 1 from storage.objects where name = $1', [path]))).rowCount).toBe(0);
  });

  it('a file from anywhere else isn’t attached', async () => {
    await expect(save(ana, lisbon, flight, `${lisbon}/someone-elses.pdf`)).rejects.toThrow(/isn't from an email/);
  });

  it('an unknown kind is "other"; no title gets one', async () => {
    const { booking_id } = await save(ana, lisbon, { ...flight, kind: 'spaceship', title: '  ' });
    expect((await db.query('select kind, title from public.trip_bookings where id = $1', [booking_id])).rows[0]).toEqual({ kind: 'other', title: 'Booking from email' });
  });

  it('not for someone who isn’t on the trip', async () => {
    await expect(save(cleo, lisbon, flight)).rejects.toThrow(/Only people on the trip/);
  });

  it('a failure note reaches only people on the trip', async () => {
    const ok = await as(db, 'service_role', (q) => q('select public.email_booking_failed($1, $2, $3) as ok', [ana, lisbon, 'That email didn’t look like a booking.']));
    expect(ok.rows[0].ok).toBe(true);
    const no = await as(db, 'service_role', (q) => q('select public.email_booking_failed($1, $2, $3) as ok', [cleo, lisbon, 'x']));
    expect(no.rows[0].ok).toBe(false);
    const n = (await db.query(`select title, body from public.notifications where user_id = $1 and kind = 'booking_email_failed'`, [ana])).rows;
    expect(n).toEqual([{ title: 'Lisbon', body: 'That email didn’t look like a booking.' }]);
  });

  it('a draft stays out of the calendar until it is checked', async () => {
    const { booking_id } = await save(ana, lisbon, { ...flight, title: 'Draft train', start_day: `${YEAR}-12-03`, end_day: `${YEAR}-12-03` });
    const token = (await as(db, ana, (q) => q('select public.my_calendar_link() as t'))).rows[0].t as string;
    const titles = async () => ((await as(db, null, (q) => q('select public.calendar_feed($1) as f', [token]))).rows[0].f as { title: string }[]).map((e) => e.title);
    expect(await titles()).not.toContain('Draft train');
    await as(db, ana, (q) => q('update public.trip_bookings set needs_review = false where id = $1', [booking_id]));
    expect(await titles()).toContain('Draft train');
  });

  it('a booking typed in the app is never a draft', async () => {
    await expect(as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, title, needs_review) values ($1, 'Sneaky', true)`, [lisbon]))).rejects.toThrow(/permission denied/);
  });

  it('the app still can’t set where a booking came from', async () => {
    await expect(as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, title, source) values ($1, 'Mine', 'email')`, [lisbon]))).rejects.toThrow(/permission denied/);
    const { rows } = await as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, title) values ($1, 'Typed in') returning source`, [lisbon]));
    expect(rows[0].source).toBe('app');
  });
});

describe('deleting an account', () => {
  it('removes its addresses and what arrived', async () => {
    const gus = await createUser(db, 'Gus');
    const trip = await createTrip(db, gus, [], 'Gone');
    await claim(await inbox(gus, trip));
    await db.query('update public.profiles set deleted_at = now() where id = $1', [gus]);
    expect((await db.query('select 1 from public.trip_inboxes where user_id = $1', [gus])).rowCount).toBe(0);
    expect((await db.query('select 1 from public.inbox_events where user_id = $1', [gus])).rowCount).toBe(0);
  });
});
