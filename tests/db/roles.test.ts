/**
 * Co-organizers, handing a trip over, duplicating a trip and archiving it
 * (migrations 20261218000000_co_organizer_enum, 20261218000100_roles_duplicate_archive).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb, YEAR } from './helpers';

let db: Client;
let owner: string, co: string, ben: string, cleo: string, outsider: string, trip: string;

const role = async (user: string, t = trip) => (await db.query('select role from public.trip_members where trip_id = $1 and user_id = $2', [t, user])).rows[0]?.role ?? null;
const setRole = (who: string, user: string, r: string) => as(db, who, (q) => q('select public.set_member_role($1, $2, $3)', [trip, user, r]));

beforeAll(async () => {
  db = await startDb('tripley_roles');
  owner = await createUser(db, 'Olga');
  co = await createUser(db, 'Cora');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, owner, [co, ben, cleo], 'Kyoto');
});

afterAll(async () => {
  await db?.end();
});

describe('co-organizers', () => {
  it('only the owner makes someone a co-organizer, and they’re told', async () => {
    await expect(setRole(ben, co, 'co_organizer')).rejects.toThrow(/Only the organizer/);
    await expect(setRole(outsider, co, 'co_organizer')).rejects.toThrow(/Trip not found/);
    await expect(setRole(owner, co, 'organizer')).rejects.toThrow(/co-organizer or a member/);
    await expect(setRole(owner, owner, 'member')).rejects.toThrow(/Hand over the trip/);
    await setRole(owner, co, 'co_organizer');
    expect(await role(co)).toBe('co_organizer');
    const n = (await db.query(`select body from public.notifications where user_id = $1 and kind = 'role_changed'`, [co])).rows;
    expect(n.map((r) => r.body)).toEqual(['You’re now a co-organizer of this trip.'.replace('’', "'")]);
  });

  it('a co-organizer edits the trip and tidies others’ things, like the organizer', async () => {
    expect((await as(db, co, (q) => q(`update public.trips set name = 'Kyoto & Osaka' where id = $1`, [trip]))).rowCount).toBe(1);
    expect((await as(db, ben, (q) => q(`update public.trips set name = 'Nope' where id = $1`, [trip]))).rowCount).toBe(0);
    const stop = (await as(db, ben, (q) => q(`insert into public.itinerary_items (trip_id, day, title) values ($1, '${YEAR}-12-02', 'Fushimi Inari') returning id`, [trip]))).rows[0].id;
    expect((await as(db, co, (q) => q(`update public.itinerary_items set title = 'Fushimi Inari at dawn' where id = $1`, [stop]))).rowCount).toBe(1);
    expect((await as(db, cleo, (q) => q(`update public.itinerary_items set title = 'Mine now' where id = $1`, [stop]))).rowCount).toBe(0);
  });

  it('but can’t delete the trip, promote others or hand it over', async () => {
    expect((await as(db, co, (q) => q('delete from public.trips where id = $1', [trip]))).rowCount).toBe(0);
    await expect(setRole(co, ben, 'co_organizer')).rejects.toThrow(/Only the organizer/);
    await expect(as(db, co, (q) => q('select public.transfer_trip($1, $2)', [trip, co]))).rejects.toThrow(/Only the organizer/);
    await expect(as(db, co, (q) => q(`update public.trip_members set role = 'organizer' where trip_id = $1 and user_id = $2`, [trip, co]))).rejects.toThrow(/permission denied/);
  });

  it('removing people: organizers remove members; only the owner removes a co-organizer; co-organizers can leave', async () => {
    const extra = await createUser(db, 'Eve');
    const code = (await db.query('select invite_code from public.trips where id = $1', [trip])).rows[0].invite_code;
    await as(db, extra, (q) => q('select public.join_trip_by_code($1)', [code]));
    expect((await as(db, co, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, extra]))).rowCount).toBe(1);
    await setRole(owner, ben, 'co_organizer');
    expect((await as(db, co, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, ben]))).rowCount).toBe(0);
    expect((await as(db, co, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, owner]))).rowCount).toBe(0);
    expect((await as(db, ben, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, ben]))).rowCount).toBe(1);
    expect(await role(ben)).toBeNull();
    await as(db, ben, (q) => q('select public.join_trip_by_code($1)', [code]));
    expect(await role(ben)).toBe('member');
  });

  it('back to member', async () => {
    await setRole(owner, ben, 'co_organizer');
    await setRole(owner, ben, 'member');
    expect(await role(ben)).toBe('member');
  });
});

describe('handing the trip over', () => {
  it('only to someone on the trip; the old owner stays as a co-organizer', async () => {
    await expect(as(db, owner, (q) => q('select public.transfer_trip($1, $2)', [trip, outsider]))).rejects.toThrow(/aren't on this trip/);
    await as(db, owner, (q) => q('select public.transfer_trip($1, $2)', [trip, cleo]));
    expect((await db.query('select organizer_id from public.trips where id = $1', [trip])).rows[0].organizer_id).toBe(cleo);
    expect([await role(cleo), await role(owner)]).toEqual(['organizer', 'co_organizer']);
    expect((await db.query(`select count(*)::int as n from public.notifications where user_id = $1 and kind = 'organizer_changed'`, [cleo])).rows[0].n).toBe(1);
    // The new owner can delete it now; the old one can't.
    await expect(setRole(owner, co, 'member')).rejects.toThrow(/Only the organizer/);
    await setRole(cleo, co, 'member');
  });
});

describe('duplicating a trip', () => {
  let copy: string;

  beforeAll(async () => {
    await as(db, cleo, (q) => q(`update public.trips set starts_on = '${YEAR}-12-01', ends_on = '${YEAR}-12-05', destination = 'Kyoto, Japan', timezone = 'Asia/Tokyo', budget_minor = 120000 where id = $1`, [trip]));
    await as(db, cleo, (q) => q(`insert into public.itinerary_items (trip_id, day, title, starts_at, kind, cost_minor, cost_currency) values ($1, '${YEAR}-12-03', 'Tea ceremony', '15:00', 'event', 3000, 'JPY')`, [trip]));
    await as(db, ben, (q) => q(`insert into public.trip_suggestions (trip_id, category, name) values ($1, 'food', 'Nishiki market')`, [trip]));
    await as(db, ben, (q) => q(`insert into public.trip_tasks (trip_id, kind, title) values ($1, 'group', 'Buy JR passes')`, [trip]));
    await as(db, ben, (q) => q(`insert into public.trip_tasks (trip_id, kind, title) values ($1, 'packing', 'Ben’s socks')`, [trip]));
    await as(db, co, (q) => q(`insert into public.trip_tasks (trip_id, kind, title) values ($1, 'packing', 'Cora’s camera')`, [trip]));
  });

  it('anyone on the trip starts their own copy: the plan moved to the new dates, ideas, tasks, their own packing', async () => {
    copy = (await as(db, ben, (q) => q(`select public.duplicate_trip($1, '${YEAR + 1}-04-01', 'Kyoto again') as id`, [trip]))).rows[0].id;
    const t = (await db.query('select name, organizer_id, starts_on::text, ends_on::text, destination, timezone, budget_minor, base_currency from public.trips where id = $1', [copy])).rows[0];
    expect(t).toEqual({ name: 'Kyoto again', organizer_id: ben, starts_on: `${YEAR + 1}-04-01`, ends_on: `${YEAR + 1}-04-05`, destination: 'Kyoto, Japan', timezone: 'Asia/Tokyo', budget_minor: '120000', base_currency: 'EUR' });
    const stops = (await db.query('select day::text, title, kind, cost_minor from public.itinerary_items where trip_id = $1 order by day, title', [copy])).rows;
    expect(stops).toEqual([
      { day: `${YEAR + 1}-04-02`, title: 'Fushimi Inari at dawn', kind: null, cost_minor: null },
      { day: `${YEAR + 1}-04-03`, title: 'Tea ceremony', kind: 'event', cost_minor: '3000' },
    ]);
    expect((await db.query('select name from public.trip_suggestions where trip_id = $1', [copy])).rows.map((r) => r.name)).toEqual(['Nishiki market']);
    expect((await db.query('select kind, title, done from public.trip_tasks where trip_id = $1 order by kind, title', [copy])).rows).toEqual([
      { kind: 'group', title: 'Buy JR passes', done: false },
      { kind: 'packing', title: 'Ben’s socks', done: false },
    ]);
  });

  it('only Ben is on the copy; nothing of the others’ comes with it', async () => {
    expect((await db.query('select user_id, role from public.trip_members where trip_id = $1', [copy])).rows).toEqual([{ user_id: ben, role: 'organizer' }]);
    expect((await as(db, cleo, (q) => q('select 1 from public.trips where id = $1', [copy]))).rowCount).toBe(0);
  });

  it('not from a trip you’re not on, and not into the past', async () => {
    await expect(as(db, outsider, (q) => q(`select public.duplicate_trip($1, '${YEAR + 1}-04-01')`, [trip]))).rejects.toThrow(/Trip not found/);
    await expect(as(db, ben, (q) => q(`select public.duplicate_trip($1, '2020-01-01')`, [trip]))).rejects.toThrow(/start day from today/);
    const named = (await as(db, co, (q) => q(`select public.duplicate_trip($1, '${YEAR + 1}-05-01') as id`, [trip]))).rows[0].id;
    expect((await db.query('select name from public.trips where id = $1', [named])).rows[0].name).toBe('Copy of Kyoto & Osaka');
  });
});

describe('archiving', () => {
  it('just for you: your row, nobody else’s', async () => {
    expect((await as(db, ben, (q) => q('update public.trip_members set archived_at = now() where trip_id = $1 and user_id = $2', [trip, ben]))).rowCount).toBe(1);
    expect((await as(db, ben, (q) => q('update public.trip_members set archived_at = now() where trip_id = $1 and user_id = $2', [trip, cleo]))).rowCount).toBe(0);
    const rows = (await db.query('select user_id from public.trip_members where trip_id = $1 and archived_at is not null', [trip])).rows;
    expect(rows.map((r) => r.user_id)).toEqual([ben]);
  });
});
