/**
 * What people want from a trip (migration 20261217000000_member_prefs): your
 * own answers are yours alone; the group sees totals without names.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, dev: string, outsider: string, trip: string;

const save = (who: string, cols: Record<string, unknown>) => {
  const all = { trip_id: trip, ...cols };
  const names = Object.keys(all);
  return as(db, who, (q) => q(`insert into public.trip_member_prefs (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all)));
};
const summary = (who: string) => as(db, who, (q) => q('select public.trip_prefs_summary($1) as s', [trip])).then((r) => r.rows[0].s);

beforeAll(async () => {
  db = await startDb('tripley_member_prefs');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  dev = await createUser(db, 'Dev');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, ana, [ben, cleo, dev], 'Goa');
});

afterAll(async () => {
  await db?.end();
});

describe('your own answers', () => {
  it('saved and changed by you; nobody else reads them, not even the organizer', async () => {
    await save(ben, { budget_minor: 60000, interests: ['beach', 'food', 'food'], pace: 'relaxed', diet: '  Vegetarian ', access_needs: null });
    const mine = await as(db, ben, (q) => q('select budget_minor, interests, diet from public.trip_member_prefs where trip_id = $1', [trip]));
    expect(mine.rows).toEqual([{ budget_minor: '60000', interests: ['beach', 'food'], diet: 'Vegetarian' }]);
    expect((await as(db, ana, (q) => q('select * from public.trip_member_prefs where trip_id = $1', [trip]))).rowCount).toBe(0);
    expect((await as(db, ana, (q) => q(`update public.trip_member_prefs set budget_minor = 1 where user_id = $1`, [ben]))).rowCount).toBe(0);
    await as(db, ben, (q) => q(`update public.trip_member_prefs set pace = 'balanced' where trip_id = $1`, [trip]));
  });

  it('only on trips you’re on, only for yourself, only the listed interests', async () => {
    await expect(save(outsider, { pace: 'packed' })).rejects.toThrow(/row-level security|foreign key/);
    await expect(save(cleo, { user_id: ana, pace: 'packed' })).rejects.toThrow(/permission denied/);
    await expect(save(cleo, { interests: ['bungee'] })).rejects.toThrow(/check constraint/);
    await expect(save(cleo, { pace: 'frantic' })).rejects.toThrow(/check constraint/);
  });
});

describe('the group’s totals', () => {
  it('who hasn’t answered, but no budget range until three gave one', async () => {
    await save(cleo, { budget_minor: 90000, interests: ['food', 'nightlife'], pace: 'relaxed', diet: 'vegetarian', access_needs: 'Step-free routes' });
    const s = await summary(dev);
    expect([s.members, s.answered, s.budget_count, s.budget]).toEqual([4, 2, 2, null]);
    expect(s.waiting.sort()).toEqual([ana, dev].sort());
  });

  it('then the range and middle; interests and pace counted; needs listed once, without names', async () => {
    await save(dev, { budget_minor: 40000, interests: ['food'], pace: 'packed' });
    const s = await summary(ana);
    expect(s.budget).toEqual({ min: 40000, median: 60000, max: 90000 });
    expect(s.interests).toEqual([
      { interest: 'food', count: 3 },
      { interest: 'beach', count: 1 },
      { interest: 'nightlife', count: 1 },
    ]);
    expect(s.pace).toEqual({ balanced: 1, relaxed: 1, packed: 1 });
    expect(s.diets).toEqual(['vegetarian']);
    expect(s.access).toEqual(['Step-free routes']);
    expect(JSON.stringify(s)).not.toContain(ben);
  });

  it('only for people on the trip; leaving removes your answers', async () => {
    await expect(summary(outsider)).rejects.toThrow(/Trip not found/);
    await as(db, dev, (q) => q('delete from public.trip_members where trip_id = $1 and user_id = $2', [trip, dev]));
    const s = await summary(ana);
    expect([s.members, s.answered, s.budget]).toEqual([3, 2, null]);
  });
});
