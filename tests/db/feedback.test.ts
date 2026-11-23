/**
 * In-app feedback and the admin page with the payments milestone
 * (migration 20261206000000_feedback_admin).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cal: string, dee: string, admin: string;
const today = new Date().toISOString().slice(0, 10);
const dayFrom = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const send = (who: string | null, row: Record<string, unknown>) => {
  const cols = Object.keys(row);
  return as(db, who, (q) =>
    q(`insert into public.feedback (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row)),
  );
};
const overview = (who: string) => as(db, who, (q) => q('select public.admin_overview() as o')).then((r) => r.rows[0].o);
const list = (who: string, before: string | null = null, limit = 50) =>
  as(db, who, (q) => q('select public.admin_feedback($1, $2) as f', [before, limit])).then((r) => r.rows[0].f as { message: string; sender: string; created_at: string }[]);

/** A trip with these members, dates, and stops on its days. */
async function trip(organizer: string, members: string[], from: string, to: string, stops: number, stopDay = from) {
  const id = await createTrip(db, organizer, members, 'Trip');
  await db.query('update public.trips set starts_on = $2, ends_on = $3 where id = $1', [id, from, to]);
  for (let i = 0; i < stops; i += 1) {
    await as(db, organizer, (q) => q('insert into public.itinerary_items (trip_id, day, title) values ($1, $2, $3)', [id, stopDay, `Stop ${i}`]));
  }
  return id;
}
async function bill(tripId: string, by: string, day: string) {
  await db.query(
    `insert into public.bills (trip_id, paid_by, created_by, title, bill_date, currency, split_mode, subtotal_minor, total_minor, total_base_minor)
     values ($1, $2, $2, 'Dinner', $3, 'EUR', 'equal', 100, 100, 100)`,
    [tripId, by, day],
  );
}

beforeAll(async () => {
  db = await startDb('tripley_feedback');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cal = await createUser(db, 'Cal');
  dee = await createUser(db, 'Dee');
  admin = await createUser(db, 'Ada Admin');
});

afterAll(async () => {
  await db?.end();
});

describe('sending feedback', () => {
  it('anyone signed in sends their own: trimmed, the server’s time', async () => {
    await send(ana, { message: '  The map is slow  ', screen: '/trip/[id]/map', app_version: '1.0.0', platform: 'android', created_at: '2020-01-01T00:00:00Z' });
    const { rows } = await db.query('select message, screen, app_version, platform, created_at > now() - interval \'1 minute\' as fresh from public.feedback where user_id = $1', [ana]);
    expect(rows).toEqual([{ message: 'The map is slow', screen: '/trip/[id]/map', app_version: '1.0.0', platform: 'android', fresh: true }]);
  });

  it('not in someone else’s name, not signed out, not empty', async () => {
    await expect(send(ben, { user_id: ana, message: 'Hi' })).rejects.toThrow(/row-level security/);
    await expect(send(null, { message: 'Hi' })).rejects.toThrow(/permission denied/);
    await expect(send(ben, { message: '   ' })).rejects.toThrow(/check constraint/);
    await expect(send(ben, { message: 'x'.repeat(2001) })).rejects.toThrow(/check constraint/);
  });

  it('the screen is a route pattern: no ids, no odd characters', async () => {
    await expect(send(ben, { message: 'Hi', screen: '/trip/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed/map' })).rejects.toThrow(/check constraint/);
    await expect(send(ben, { message: 'Hi', screen: 'https://evil.example' })).rejects.toThrow(/check constraint/);
    await expect(send(ben, { message: 'Hi', platform: 'windows' })).rejects.toThrow(/check constraint/);
  });

  it('a screenshot only from your own folder', async () => {
    await send(ben, { message: 'Look', screenshot_path: `${ben}/shot1.jpg` });
    await expect(send(ben, { message: 'Look', screenshot_path: `${ana}/shot1.jpg` })).rejects.toThrow(/row-level security/);
    await expect(send(ben, { message: 'Look', screenshot_path: `${ben}/../x.jpg` })).rejects.toThrow(/check constraint/);
  });

  it('you see what you sent, not what others sent; nobody edits or deletes it', async () => {
    const mine = await as(db, ana, (q) => q('select message from public.feedback'));
    expect(mine.rows).toEqual([{ message: 'The map is slow' }]);
    await expect(as(db, ana, (q) => q(`update public.feedback set message = 'x'`))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('delete from public.feedback'))).rejects.toThrow(/permission denied/);
  });

  it('ten a day each', async () => {
    for (let i = 0; i < 9; i += 1) await send(cal, { message: `Idea ${i}` });
    await send(cal, { message: 'Idea 9' });
    await expect(send(cal, { message: 'Idea 10' })).rejects.toThrow(/a lot of feedback for one day/);
  });
});

describe('screenshots in storage', () => {
  const put = (who: string, path: string) =>
    as(db, who, (q) => q(`insert into storage.objects (bucket_id, name, owner) values ('feedback', $1, $2)`, [path, who]));
  const sees = async (who: string, path: string) =>
    (await as(db, who, (q) => q(`select 1 from storage.objects where bucket_id = 'feedback' and name = $1`, [path]))).rowCount === 1;

  it('upload to your own folder only; the bucket is private', async () => {
    await put(ben, `${ben}/shot1.jpg`);
    await expect(put(ben, `${ana}/shot2.jpg`)).rejects.toThrow(/row-level security/);
    const { rows } = await db.query(`select public from storage.buckets where id = 'feedback'`);
    expect(rows).toEqual([{ public: false }]);
  });

  it('you and the admins see it; nobody else does', async () => {
    expect(await sees(ben, `${ben}/shot1.jpg`)).toBe(true);
    expect(await sees(ana, `${ben}/shot1.jpg`)).toBe(false);
    expect(await sees(admin, `${ben}/shot1.jpg`)).toBe(false);
    await db.query('insert into public.app_admins (user_id) values ($1)', [admin]);
    expect(await sees(admin, `${ben}/shot1.jpg`)).toBe(true);
  });
});

describe('admins', () => {
  it('nobody makes themselves an admin', async () => {
    await expect(as(db, ana, (q) => q('insert into public.app_admins (user_id) values ($1)', [ana]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select * from public.app_admins'))).rejects.toThrow(/permission denied/);
  });

  it('is_app_admin answers for yourself', async () => {
    expect((await as(db, ana, (q) => q('select public.is_app_admin() as a'))).rows[0].a).toBe(false);
    expect((await as(db, admin, (q) => q('select public.is_app_admin() as a'))).rows[0].a).toBe(true);
  });

  it('only admins see the admin page', async () => {
    await expect(overview(ana)).rejects.toThrow(/Only for Tripley admins/);
    await expect(list(ana)).rejects.toThrow(/Only for Tripley admins/);
    await expect(as(db, null, (q) => q('select public.admin_overview()'))).rejects.toThrow(/permission denied/);
  });

  it('admins read all feedback, newest first, a page at a time, with who sent it', async () => {
    const all = await list(admin);
    expect(all).toHaveLength(12);
    expect(all.map((f) => f.sender)).toContain('Ana');
    expect(all.find((f) => f.sender === 'Ana')).toMatchObject({ message: 'The map is slow', screen: '/trip/[id]/map', platform: 'android' });
    const page = await list(admin, null, 5);
    expect(page).toHaveLength(5);
    const next = await list(admin, page[4].created_at, 5);
    expect(next.every((f) => f.created_at < page[4].created_at)).toBe(true);
    const direct = await as(db, admin, (q) => q('select count(*)::int as n from public.feedback'));
    expect(direct.rows[0].n).toBe(12);
  });
});

describe('the payments milestone: groups on a real trip', () => {
  it('counts started trips with 3+ members and 5+ bills or stops within them; trips with an admin apart', async () => {
    const before = await overview(admin);
    expect(before).toMatchObject({ goal: 50, real_trips: 0, real_trips_with_admins: 0, people: 5 });

    // Real: 3 members, started, 3 stops and 2 bills within its dates.
    const real = await trip(ana, [ben, cal], dayFrom(-2), dayFrom(1), 3);
    await bill(real, ana, dayFrom(-1));
    await bill(real, ben, today);
    // Real, but an admin is on it.
    await trip(ana, [ben, admin], dayFrom(-1), dayFrom(2), 5);
    // Not real: two people; not started; too little; activity outside the dates.
    await trip(ana, [ben], dayFrom(-2), dayFrom(1), 6);
    await trip(ana, [ben, cal], dayFrom(3), dayFrom(5), 6);
    await trip(ana, [ben, cal, dee], dayFrom(-2), dayFrom(1), 4);
    const outside = await trip(ana, [ben, cal], dayFrom(-2), dayFrom(1), 0);
    for (let i = 0; i < 5; i += 1) await bill(outside, ana, dayFrom(-10));

    expect(await overview(admin)).toMatchObject({ goal: 50, real_trips: 1, real_trips_with_admins: 1, trips: 6, feedback_week: 12 });
  });
});

describe('deleting an account takes its feedback', () => {
  it('the screenshot is on the list of files to remove first', async () => {
    const { rows } = await db.query('select bucket, path from public.account_files($1)', [ben]);
    expect(rows).toContainEqual({ bucket: 'feedback', path: `${ben}/shot1.jpg` });
  });

  it('the feedback rows go when the profile is deleted', async () => {
    await db.query(`delete from storage.objects where bucket_id = 'feedback' and owner = $1`, [ben]);
    await db.query('update public.profiles set deleted_at = now() where id = $1', [ben]);
    const { rows } = await db.query('select count(*)::int as n from public.feedback where user_id = $1', [ben]);
    expect(rows[0].n).toBe(0);
  });
});
