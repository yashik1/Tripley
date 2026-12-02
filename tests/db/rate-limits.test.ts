/**
 * Shared request limits (20261222000100_rate_limits.sql): counted in the
 * database, so they hold across restarts and several web servers, and requests
 * arriving at the same moment can't slip past the limit.
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, connect, createUser, startDb } from './helpers';

let db: Client;
let ana: string;
const hit = (bucket: string, limit: number, windowSeconds = 600, count = true, c: Client = db) =>
  as(c, 'service_role', (q) => q('select public.rate_hit($1, $2, $3, $4) as ok', [bucket, limit, windowSeconds, count])).then((r) => r.rows[0].ok as boolean);

beforeAll(async () => {
  db = await startDb('rate_limits');
  ana = await createUser(db, 'Ana');
});
afterAll(async () => {
  await db?.end();
});

describe('rate_hit', () => {
  it('allows up to the limit in a window, then refuses', async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 5; i++) results.push(await hit('t:basic', 3));
    expect(results).toEqual([true, true, true, false, false]);
  });

  it('a new window starts once the old one has passed', async () => {
    expect(await hit('t:window', 1)).toBe(true);
    expect(await hit('t:window', 1)).toBe(false);
    await db.query(`update public.rate_hits set window_start = now() - interval '11 minutes' where bucket = 't:window'`);
    expect(await hit('t:window', 1)).toBe(true);
  });

  it('checking without counting', async () => {
    expect(await hit('t:peek', 2, 600, false)).toBe(true);
    await hit('t:peek', 2);
    await hit('t:peek', 2);
    expect(await hit('t:peek', 2, 600, false)).toBe(false);
    const rows = (await db.query(`select hits from public.rate_hits where bucket = 't:peek'`)).rows;
    expect(rows[0].hits).toBe(2);
  });

  it('requests at the same moment on separate connections are counted one by one', async () => {
    const conns = await Promise.all(Array.from({ length: 12 }, () => connect()));
    try {
      const results = await Promise.all(conns.map((c) => hit('t:race', 5, 600, true, c)));
      expect(results.filter(Boolean).length).toBe(5);
      expect((await db.query(`select hits from public.rate_hits where bucket = 't:race'`)).rows[0].hits).toBe(12);
    } finally {
      await Promise.all(conns.map((c) => c.end()));
    }
  });

  it('one bucket doesn’t use up another’s allowance', async () => {
    await hit('t:a', 1);
    expect(await hit('t:a', 1)).toBe(false);
    expect(await hit('t:b', 1)).toBe(true);
  });

  it('only the service role; nobody reads or writes the table', async () => {
    await expect(as(db, ana, (q) => q(`select public.rate_hit('x', 1, 60)`))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q(`select public.rate_hit('x', 1, 60)`))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select * from public.rate_hits'))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q(`delete from public.rate_hits`))).rejects.toThrow(/permission denied/);
    await expect(hit('', 1)).rejects.toThrow(/bucket/);
  });

  it('old rows are pruned', async () => {
    await hit('t:old', 1);
    await db.query(`update public.rate_hits set window_start = now() - interval '2 days' where bucket = 't:old'`);
    await db.query('select public.prune_rate_hits()');
    expect((await db.query(`select count(*)::int as n from public.rate_hits where bucket = 't:old'`)).rows[0].n).toBe(0);
  });
});
