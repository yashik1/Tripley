/**
 * Trip budget and bill categories (migration 20261208000000_trip_budget).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, trip: string;

/** An equal split of `total` between the people, paid by `payer`. */
function bill(extra: Record<string, unknown>, total = 60_00, people = [ana, ben], payer = ana) {
  const each = total / people.length;
  return JSON.stringify({
    trip_id: trip,
    paid_by: payer,
    title: 'Dinner',
    currency: 'EUR',
    split_mode: 'equal',
    total_minor: total,
    total_base_minor: total,
    items: [],
    shares: people.map((user_id) => ({ user_id, amount_minor: each, amount_base_minor: each })),
    ...extra,
  });
}
const save = (who: string, payload: string) => as(db, who, (q) => q('select public.save_bill($1) as id', [payload])).then((r) => r.rows[0].id as string);
const categoryOf = async (id: string) => (await db.query('select category from public.bills where id = $1', [id])).rows[0].category as string;

beforeAll(async () => {
  db = await startDb('tripley_budget');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  trip = await createTrip(db, ana, [ben], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('bill categories', () => {
  it('a bill keeps the category it was saved with', async () => {
    const id = await save(ana, bill({ title: 'Alfama flat', category: 'stay' }));
    expect(await categoryOf(id)).toBe('stay');
  });

  it('no category (an older app): "other" for a new bill, unchanged on an edit', async () => {
    const id = await save(ana, bill({ title: 'Something' }));
    expect(await categoryOf(id)).toBe('other');
    const food = await save(ana, bill({ title: 'Tapas', category: 'food' }));
    await save(ana, bill({ id: food, title: 'Tapas night' }));
    expect(await categoryOf(food)).toBe('food');
    await save(ana, bill({ id: food, title: 'Tapas night', category: 'activities' }));
    expect(await categoryOf(food)).toBe('activities');
  });

  it('an unknown category is refused', async () => {
    await expect(save(ana, bill({ category: 'casino' }))).rejects.toThrow(/Unknown bill category/);
  });

  it('everyone on the trip reads the category with the bill', async () => {
    const { rows } = await as(db, ben, (q) => q(`select title, category from public.bills where trip_id = $1 and title = 'Alfama flat'`, [trip]));
    expect(rows).toEqual([{ title: 'Alfama flat', category: 'stay' }]);
  });
});

describe('the trip budget', () => {
  it('the organizer sets it; others can’t', async () => {
    await as(db, ana, (q) => q('update public.trips set budget_minor = 2000_00 where id = $1', [trip]));
    await as(db, ben, (q) => q('update public.trips set budget_minor = 1_00 where id = $1', [trip]));
    const { rows } = await db.query('select budget_minor from public.trips where id = $1', [trip]);
    expect(rows[0].budget_minor).toBe('200000');
  });

  it('members read it; it can be cleared; never negative', async () => {
    const { rows } = await as(db, ben, (q) => q('select budget_minor from public.trips where id = $1', [trip]));
    expect(rows[0].budget_minor).toBe('200000');
    await expect(as(db, ana, (q) => q('update public.trips set budget_minor = -1 where id = $1', [trip]))).rejects.toThrow(/check constraint/);
    await as(db, ana, (q) => q('update public.trips set budget_minor = null where id = $1', [trip]));
    expect((await db.query('select budget_minor from public.trips where id = $1', [trip])).rows[0].budget_minor).toBeNull();
  });
});
