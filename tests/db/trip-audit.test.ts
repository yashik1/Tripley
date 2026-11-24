/**
 * The trip's edit history (migration 20261214000000_trip_audit): bills,
 * payments and members are recorded by the database; people on the trip can
 * read it, nobody can write it.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, outsider: string, trip: string;

function payload(extra: Record<string, unknown> = {}) {
  const shares = [ana, ben].map((user_id) => ({ user_id, amount_minor: 4500, amount_base_minor: 4500 }));
  return JSON.stringify({
    trip_id: trip,
    paid_by: ana,
    title: 'Dinner',
    currency: 'EUR',
    split_mode: 'equal',
    total_minor: 9000,
    total_base_minor: 9000,
    items: [],
    shares,
    ...extra,
  });
}
const save = (who: string, p: string) => as(db, who, (q) => q('select public.save_bill($1) as id', [p])).then((r) => r.rows[0].id as string);
const history = async (where = 'true', params: unknown[] = []) =>
  (await db.query(`select actor, entity, entity_id, action, summary from public.trip_audit where trip_id = $1 and ${where} order by id`, [trip, ...params])).rows;

beforeAll(async () => {
  db = await startDb('tripley_trip_audit');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, ana, [ben, cleo], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('members', () => {
  it('everyone who joined, including the organizer', async () => {
    const rows = await history(`entity = 'member'`);
    expect(rows.map((r) => [r.action, r.entity_id, r.actor])).toEqual([
      ['joined', ana, ana],
      ['joined', ben, ben],
      ['joined', cleo, cleo],
    ]);
    expect(rows[0].summary.role).toBe('organizer');
  });
});

describe('bills', () => {
  let bill: string;

  it('added, with what it was', async () => {
    bill = await save(ana, payload());
    const [row] = await history(`entity_id = $2`, [bill]);
    expect(row).toMatchObject({ actor: ana, entity: 'bill', action: 'added', summary: { title: 'Dinner', total_minor: 9000, currency: 'EUR', paid_by: ana } });
  });

  it('an edit lists each field that changed, before and after', async () => {
    await save(ana, payload({ id: bill, title: 'Dinner at Zé', total_minor: 10000, total_base_minor: 10000, shares: [ana, ben].map((user_id) => ({ user_id, amount_minor: 5000, amount_base_minor: 5000 })) }));
    const rows = await history(`entity_id = $2 and action = 'changed'`, [bill]);
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe(ana);
    expect(rows[0].summary.changes).toEqual({ title: ['Dinner', 'Dinner at Zé'], total_minor: [9000, 10000] });
  });

  it('a save that only changed who’s in the split is still an edit', async () => {
    await save(ana, payload({ id: bill, title: 'Dinner at Zé', total_minor: 10000, total_base_minor: 10000, shares: [ana, ben, cleo].map((user_id, i) => ({ user_id, amount_minor: i === 0 ? 3334 : 3333, amount_base_minor: i === 0 ? 3334 : 3333 })) }));
    const rows = await history(`entity_id = $2 and action = 'changed'`, [bill]);
    expect(rows).toHaveLength(2);
    expect(rows[1].summary.changes).toEqual({});
  });

  it('deleted', async () => {
    await as(db, ana, (q) => q('delete from public.bills where id = $1', [bill]));
    const rows = await history(`entity_id = $2`, [bill]);
    expect(rows.map((r) => r.action)).toEqual(['added', 'changed', 'changed', 'deleted']);
    expect(rows[3]).toMatchObject({ actor: ana, summary: { title: 'Dinner at Zé', total_minor: 10000 } });
  });
});

describe('payments', () => {
  it('recorded, confirmed, disputed and undone', async () => {
    const paid = (await as(db, ben, (q) => q(`insert into public.settlements (trip_id, to_user, amount_base_minor) values ($1, $2, 1500) returning id`, [trip, ana]))).rows[0].id;
    await as(db, ana, (q) => q(`select public.respond_to_settlement($1, 'confirmed')`, [paid]));
    const other = (await as(db, cleo, (q) => q(`insert into public.settlements (trip_id, to_user, amount_base_minor) values ($1, $2, 700) returning id`, [trip, ana]))).rows[0].id;
    await as(db, ana, (q) => q(`select public.respond_to_settlement($1, 'disputed')`, [other]));
    const undone = (await as(db, cleo, (q) => q(`insert into public.settlements (trip_id, to_user, amount_base_minor) values ($1, $2, 300) returning id`, [trip, ben]))).rows[0].id;
    await as(db, cleo, (q) => q('delete from public.settlements where id = $1', [undone]));
    const rows = await history(`entity = 'settlement'`);
    expect(rows.map((r) => [r.action, r.actor, r.summary.from, r.summary.to, Number(r.summary.amount_base_minor)])).toEqual([
      ['paid', ben, ben, ana, 1500],
      ['confirmed', ana, ben, ana, 1500],
      ['paid', cleo, cleo, ana, 700],
      ['disputed', ana, cleo, ana, 700],
      ['paid', cleo, cleo, ben, 300],
      ['deleted', cleo, cleo, ben, 300],
    ]);
  });
});

describe('who can see it', () => {
  it('people on the trip read it; others see nothing', async () => {
    const mine = await as(db, cleo, (q) => q('select count(*)::int as n from public.trip_audit where trip_id = $1', [trip]));
    expect(mine.rows[0].n).toBeGreaterThan(5);
    const theirs = await as(db, outsider, (q) => q('select count(*)::int as n from public.trip_audit where trip_id = $1', [trip]));
    expect(theirs.rows[0].n).toBe(0);
  });

  it('nobody can add, change or delete a line', async () => {
    await expect(as(db, ana, (q) => q(`insert into public.trip_audit (trip_id, actor, entity, action) values ($1, $2, 'bill', 'added')`, [trip, ana]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q(`update public.trip_audit set action = 'deleted' where trip_id = $1`, [trip]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('delete from public.trip_audit where trip_id = $1', [trip]))).rejects.toThrow(/permission denied/);
  });

  it('the trigger functions can’t be called directly', async () => {
    await expect(as(db, ana, (q) => q('select public.audit_bill()'))).rejects.toThrow(/permission denied|trigger functions can only be called as triggers/);
  });
});

describe('leaving and deleting', () => {
  it('someone leaving is recorded', async () => {
    await as(db, cleo, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, cleo]));
    const [row] = await history(`entity = 'member' and action = 'left'`);
    expect(row).toMatchObject({ actor: cleo, entity_id: cleo });
  });

  it('deleting an account: they leave, and the next person becomes organizer', async () => {
    await as(db, ana, (q) => q('select public.delete_my_account()'));
    const rows = await history(`entity = 'member' and action in ('left', 'role') and entity_id <> $2`, [cleo]);
    expect(rows.map((r) => [r.action, r.entity_id, r.actor])).toEqual([
      ['left', ana, ana],
      ['role', ben, ana],
    ]);
    expect(rows[1].summary).toMatchObject({ from: 'member', to: 'organizer' });
    // Ana's earlier lines stay, pointing at the "Former member" placeholder.
    expect((await history(`actor = $2`, [ana])).length).toBeGreaterThan(3);
  });

  it('deleting a whole trip, bills and payments included, still works and takes its history with it', async () => {
    const solo = await createTrip(db, ben, [], 'Solo');
    await as(db, ben, (q) =>
      q('select public.save_bill($1)', [
        JSON.stringify({ trip_id: solo, paid_by: ben, title: 'Coffee', currency: 'EUR', split_mode: 'equal', total_minor: 300, total_base_minor: 300, items: [], shares: [{ user_id: ben, amount_minor: 300, amount_base_minor: 300 }] }),
      ]),
    );
    expect((await db.query('select count(*)::int as n from public.trip_audit where trip_id = $1', [solo])).rows[0].n).toBe(2);
    await as(db, ben, (q) => q('delete from public.trips where id = $1', [solo]));
    expect((await db.query('select count(*)::int as n from public.trip_audit where trip_id = $1', [solo])).rows[0].n).toBe(0);
  });
});
