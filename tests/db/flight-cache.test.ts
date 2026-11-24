/**
 * The flight status cache (migration 20261220000000_flight_status_cache): only
 * the function (service role) reads or writes it.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createUser, startDb } from './helpers';

let db: Client;
let ana: string;

beforeAll(async () => {
  db = await startDb('tripley_flight_cache');
  ana = await createUser(db, 'Ana');
});

afterAll(async () => {
  await db?.end();
});

describe('flight status cache', () => {
  it('the service role keeps one answer per flight and day', async () => {
    await as(db, 'service_role', (q) => q(`insert into public.flight_status_cache (flight, day, data) values ('TP1350', '2026-11-25', '{"status":"Delayed"}')`));
    await as(db, 'service_role', (q) =>
      q(`insert into public.flight_status_cache (flight, day, data) values ('TP1350', '2026-11-25', '{"status":"Departed"}') on conflict (flight, day) do update set data = excluded.data`),
    );
    expect((await db.query('select data from public.flight_status_cache')).rows).toEqual([{ data: { status: 'Departed' } }]);
  });

  it('nobody signed in can read or write it; flight numbers are checked', async () => {
    await expect(as(db, ana, (q) => q('select * from public.flight_status_cache'))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q(`insert into public.flight_status_cache (flight, day, data) values ('BA1', '2026-11-25', '{}')`))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q('select * from public.flight_status_cache'))).rejects.toThrow(/permission denied/);
    await expect(db.query(`insert into public.flight_status_cache (flight, day, data) values ('drop table', '2026-11-25', '{}')`)).rejects.toThrow(/check constraint/);
  });
});
