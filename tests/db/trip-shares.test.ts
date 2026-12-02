/**
 * Public trip links (migration 20261221000000_trip_shares): who can make and
 * turn off links, and what shared_trip() lets the public page show.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, outsider: string, trip: string;
let anaPhoto: string, benPhoto: string, anaMemoryPhoto: string, anaPinPhoto: string;

const share = (who: string, opts: { dates?: boolean; plan?: boolean; photos?: string[]; trip?: string } = {}) =>
  as(db, who, (q) =>
    q('select * from public.create_trip_share($1, $2, $3, $4)', [opts.trip ?? trip, opts.dates ?? false, opts.plan ?? false, opts.photos ?? []]),
  ).then((r) => r.rows[0] as { id: string; code: string; photo_paths: string[] });
const publicView = async (code: string) => (await as(db, 'service_role', (q) => q('select public.shared_trip($1) as s', [code]))).rows[0].s;
const linksSeenBy = async (who: string) => (await as(db, who, (q) => q('select created_by from public.trip_shares where trip_id = $1 order by created_at', [trip]))).rows.map((r) => r.created_by);

async function addPost(author: string, path: string) {
  const post = (await db.query(`insert into public.trip_posts (trip_id, author_id, kind) values ($1, $2, 'photos') returning id`, [trip, author])).rows[0].id;
  await db.query('insert into public.post_photos (post_id, trip_id, path) values ($1, $2, $3)', [post, trip, path]);
}

beforeAll(async () => {
  db = await startDb('tripley_trip_shares');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, ana, [ben, cleo], 'Lisbon with friends');
  await db.query(
    `update public.trips set destination = 'Lisbon, Portugal', starts_on = '2026-12-10', ends_on = '2026-12-14',
       place_photo_url = 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Lisbon.jpg',
       place_photo_page = 'https://commons.wikimedia.org/wiki/File:Lisbon.jpg', place_photo_credit = 'Photo: Jo (CC BY-SA 4.0)'
     where id = $1`,
    [trip],
  );
  // The plan: two sights, a dinner, the hotel, the flight, a note, and a stop made from a booking.
  const stop = (day: string, position: number, title: string, kind: string | null) =>
    db.query(`insert into public.itinerary_items (trip_id, day, position, title, kind, created_by) values ($1, $2, $3, $4, $5, $6) returning id`, [trip, day, position, title, kind, ana]);
  await stop('2026-12-10', 0, 'Flight TP1350 to Lisbon', 'transport');
  await stop('2026-12-10', 1, 'Check in at Hotel Avenida', 'stay');
  await stop('2026-12-10', 2, 'Sunset at Miradouro', 'activity');
  await stop('2026-12-11', 0, 'Pastéis de Belém', 'food');
  await stop('2026-12-11', 1, 'Bring the passports', 'note');
  await stop('2026-12-12', 0, 'Tram 28', null);
  const fromBooking = (await stop('2026-12-12', 1, 'Fado show (booked)', null)).rows[0].id;
  await db.query(`insert into public.trip_bookings (trip_id, kind, title, itinerary_item_id, created_by) values ($1, 'ticket', 'Fado show', $2, $3)`, [trip, fromBooking, ana]);
  // Photos: Ana's in the feed, the scrapbook and on a pin; Ben's in the feed.
  anaPhoto = `${trip}/ana-feed.jpg`;
  benPhoto = `${trip}/ben-feed.jpg`;
  anaMemoryPhoto = `${trip}/ana-memory.jpg`;
  anaPinPhoto = `${trip}/ana-pin.jpg`;
  for (const [path, owner] of [[anaPhoto, ana], [benPhoto, ben], [anaMemoryPhoto, ana], [anaPinPhoto, ana]]) {
    await db.query(`insert into storage.objects (bucket_id, name, owner) values ('trip-photos', $1, $2)`, [path, owner]);
  }
  await addPost(ana, anaPhoto);
  await addPost(ben, benPhoto);
  await as(db, ana, (q) => q(`insert into public.trip_memories (trip_id, caption, happened_on, photo_paths) values ($1, 'Tiles', current_date - 1, $2)`, [trip, [anaMemoryPhoto]]));
  await as(db, ana, (q) => q(`insert into public.trip_places (trip_id, name, lat, lng, photo_path) values ($1, 'View', 38.71, -9.13, $2)`, [trip, anaPinPhoto]));
});

afterAll(async () => {
  await db?.end();
});

describe('making a link', () => {
  it('anyone on the trip can; others can’t', async () => {
    const link = await share(ben);
    expect(link.code).toMatch(/^[0-9a-f]{32}$/);
    await expect(share(outsider)).rejects.toThrow(/Trip not found/);
    await expect(as(db, null, (q) => q('select public.create_trip_share($1, false, false, $2)', [trip, []]))).rejects.toThrow(/permission denied/);
  });

  it('only photos you added to this trip, up to 12', async () => {
    const mine = await share(ana, { photos: [anaPhoto, anaMemoryPhoto, anaPinPhoto, anaPhoto] });
    expect(mine.photo_paths).toEqual([anaPhoto, anaMemoryPhoto, anaPinPhoto]);
    await expect(share(ana, { photos: [benPhoto] })).rejects.toThrow(/only photos you added/);
    await expect(share(ana, { photos: [`${trip}/made-up.jpg`] })).rejects.toThrow(/only photos you added/);
    await expect(share(ana, { photos: Array.from({ length: 13 }, (_, i) => `${trip}/p${i}.jpg`) })).rejects.toThrow(/up to 12/);
  });

  it('nobody writes links directly', async () => {
    await expect(as(db, ana, (q) => q(`insert into public.trip_shares (trip_id, code) values ($1, '0123456789abcdef')`, [trip]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('update public.trip_shares set show_plan = true'))).rejects.toThrow(/permission denied/);
  });
});

describe('what the public page shows', () => {
  it('basics always; no dates unless ticked; no plan unless ticked', async () => {
    const link = await share(ana);
    const s = await publicView(link.code);
    expect(s).toMatchObject({
      name: 'Lisbon with friends',
      destination: 'Lisbon, Portugal',
      place_photo: { url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Lisbon.jpg', credit: 'Photo: Jo (CC BY-SA 4.0)' },
      starts_on: null,
      ends_on: null,
      days: 5,
      stops: 3,
      plan: null,
      photos: [],
    });
  });

  it('the plan: sights, food and events only; no stays, transport, notes or booked stops', async () => {
    const link = await share(ana, { plan: true, dates: true });
    const s = await publicView(link.code);
    expect(s.starts_on).toBe('2026-12-10');
    expect(s.plan).toEqual([
      { day: 1, date: '2026-12-10', stops: ['Sunset at Miradouro'] },
      { day: 2, date: '2026-12-11', stops: ['Pastéis de Belém'] },
      { day: 3, date: '2026-12-12', stops: ['Tram 28'] },
    ]);
    const text = JSON.stringify(s);
    for (const hidden of ['Hotel Avenida', 'TP1350', 'passports', 'Fado']) expect(text).not.toContain(hidden);
    const noDates = await publicView((await share(ana, { plan: true })).code);
    expect(noDates.plan[0]).toEqual({ day: 1, date: null, stops: ['Sunset at Miradouro'] });
  });

  it('no names, money or locations; photos only the chosen ones that still exist', async () => {
    const link = await share(ana, { photos: [anaPinPhoto, anaPhoto] });
    expect((await publicView(link.code)).photos).toEqual([anaPinPhoto, anaPhoto]);
    await db.query('update public.trip_places set photo_path = null where photo_path = $1', [anaPinPhoto]);
    const s = await publicView(link.code);
    expect(s.photos).toEqual([anaPhoto]);
    expect(Object.keys(s).sort()).toEqual(['code', 'days', 'destination', 'ends_on', 'name', 'photos', 'place_photo', 'plan', 'shared_at', 'starts_on', 'stops', 'theme']);
    expect(JSON.stringify(s)).not.toMatch(/Ana|Ben|Cleo|38\.71/);
  });

  it('the destination photo only when it’s on', async () => {
    const link = await share(ana);
    await db.query('update public.trips set place_photo_off = true where id = $1', [trip]);
    expect((await publicView(link.code)).place_photo).toBeNull();
    await db.query('update public.trips set place_photo_off = false where id = $1', [trip]);
  });

  it('nothing for an unknown, malformed or turned-off link', async () => {
    expect(await publicView('0000000000000000')).toBeNull();
    expect(await publicView('0'.repeat(32))).toBeNull();
    expect(await publicView('0'.repeat(24))).toBeNull();
    expect(await publicView("x' or 1=1 --")).toBeNull();
    const link = await share(ana);
    await as(db, ana, (q) => q('select public.revoke_trip_share($1)', [link.id]));
    expect(await publicView(link.code)).toBeNull();
  });

  it('codes are 128 random bits: 32 hex, all different, none repeated from the UUID layout', async () => {
    const codes = (await db.query('select public.random_hex32() as c from generate_series(1, 400)')).rows.map((r) => r.c as string);
    expect(codes.every((c) => /^[0-9a-f]{32}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
    // No fixed version or variant digits leak in: every position takes many values.
    for (let i = 0; i < 32; i++) expect(new Set(codes.map((c) => c[i])).size).toBeGreaterThan(8);
    await expect(as(db, ana, (q) => q('select public.random_hex32()'))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q('select public.random_hex32()'))).rejects.toThrow(/permission denied/);
  });

  it('an old 16-character link works until it expires, then looks like it never existed', async () => {
    const link = await share(ana);
    const old = '0123456789abcdef';
    await db.query(`update public.trip_shares set code = $2, expires_at = now() + interval '30 days' where id = $1`, [link.id, old]);
    expect((await publicView(old)).name).toBeTruthy();
    await db.query(`update public.trip_shares set expires_at = now() - interval '1 second' where id = $1`, [link.id]);
    expect(await publicView(old)).toBeNull();
    // Same answer as a code that was never made.
    expect(await publicView('fedcba9876543210')).toBeNull();
  });

  it('a new link has no end date until it is turned off', async () => {
    const link = await share(ana);
    const row = (await db.query('select expires_at from public.trip_shares where id = $1', [link.id])).rows[0];
    expect(row.expires_at).toBeNull();
    expect(await publicView(link.code)).not.toBeNull();
  });

  it('only the service role can read it', async () => {
    const link = await share(ana);
    await expect(as(db, null, (q) => q('select public.shared_trip($1)', [link.code]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select public.shared_trip($1)', [link.code]))).rejects.toThrow(/permission denied/);
  });
});

describe('seeing and turning off links', () => {
  it('you see yours; organizers see everyone’s', async () => {
    const before = await linksSeenBy(cleo);
    await share(cleo);
    expect(await linksSeenBy(cleo)).toEqual([...before, cleo]);
    expect(new Set(await linksSeenBy(cleo))).toEqual(new Set([cleo]));
    expect(new Set(await linksSeenBy(ana))).toEqual(new Set([ana, ben, cleo]));
    expect(await linksSeenBy(outsider)).toEqual([]);
  });

  it('an organizer can turn off anyone’s link; a member only their own', async () => {
    const bens = await share(ben);
    const cleos = await share(cleo);
    await expect(as(db, cleo, (q) => q('select public.revoke_trip_share($1)', [bens.id]))).rejects.toThrow(/Link not found/);
    await as(db, ana, (q) => q('select public.revoke_trip_share($1)', [bens.id]));
    await as(db, cleo, (q) => q('select public.revoke_trip_share($1)', [cleos.id]));
    expect(await publicView(bens.code)).toBeNull();
    expect(await publicView(cleos.code)).toBeNull();
  });

  it('leaving the trip removes your links', async () => {
    const link = await share(cleo);
    await as(db, cleo, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = auth.uid()', [trip]));
    expect(await publicView(link.code)).toBeNull();
    expect((await db.query('select count(*)::int as n from public.trip_shares where created_by = $1', [cleo])).rows[0].n).toBe(0);
  });

  it('at most 20 new links a day each', async () => {
    const other = await createTrip(db, outsider, [], 'Solo');
    for (let i = 0; i < 20; i += 1) await share(outsider, { trip: other });
    await expect(share(outsider, { trip: other })).rejects.toThrow(/a lot of links today/);
  });

  it('deleting the trip removes them all', async () => {
    const other = await createTrip(db, ben, [ana], 'Porto');
    const link = await share(ana, { trip: other });
    await as(db, ben, (q) => q('delete from public.trips where id = $1', [other]));
    expect(await publicView(link.code)).toBeNull();
  });
});
