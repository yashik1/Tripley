/**
 * AI helpers free for everyone, switchable back to Pro, with a status check
 * the app polls while a slow read finishes (migration 20261205000000_ai_free_for_all).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let free: string, pro: string, bonus: string, outsider: string, trip: string;
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const file = () => `${trip}/r${n}.jpg`;
type R = { status: string; scans_left?: number; limit?: number; result?: unknown; code?: string; message?: string };

/** What the functions do: reserve with Pro's monthly limit (60). */
const reserve = (user: string, request = id(), path = file()) =>
  as(db, 'service_role', (q) => q('select public.reserve_ai_scan($1, $2, $3, $4, 60, 100) as r', [user, request, trip, path])).then((r) => r.rows[0].r as R);
const fail = (user: string, request: string, code: string, message: string) =>
  as(db, 'service_role', (q) => q('select public.fail_ai_scan($1, $2, $3, $4) as ok', [user, request, code, message])).then((r) => r.rows[0].ok as boolean);
const finish = (user: string, request: string, result: unknown) =>
  as(db, 'service_role', (q) => q('select public.finish_ai_scan($1, $2, $3)', [user, request, JSON.stringify(result)]));
const status = (user: string | null, request: string) => as(db, user, (q) => q('select public.ai_request_status($1) as s', [request])).then((r) => r.rows[0].s as R);
const used = async (user: string) => (await db.query('select ai_scans_used from public.accounts where user_id = $1', [user])).rows[0].ai_scans_used as number;
const setSwitch = (sql: string) => db.query(`update public.trip_feature_catalog set ${sql} where feature_key = 'ai_helpers'`);

beforeAll(async () => {
  db = await startDb('tripley_ai_free');
  free = await createUser(db, 'Fay Free');
  pro = await createUser(db, 'Pia Pro');
  bonus = await createUser(db, 'Bo Bonus');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, free, [pro, bonus], 'Lisbon');
  await db.query(`update public.accounts set plan = 'pro', plan_expires_at = now() + interval '30 days' where user_id = $1`, [pro]);
  await db.query(`update public.accounts set bonus_pro_until = now() + interval '30 days' where user_id = $1`, [bonus]);
});

afterAll(async () => {
  await db?.end();
});

describe('free for everyone, for now', () => {
  it('the switch is on and set to free', async () => {
    const { rows } = await db.query(`select enabled, minimum_plan from public.trip_feature_catalog where feature_key = 'ai_helpers'`);
    expect(rows).toEqual([{ enabled: true, minimum_plan: 'free' }]);
  });

  it('everyone signed in can read the switch (the app shows or hides the AI buttons)', async () => {
    const { rows } = await as(db, free, (q) => q(`select minimum_plan from public.trip_feature_catalog where feature_key = 'ai_helpers'`));
    expect(rows).toEqual([{ minimum_plan: 'free' }]);
  });

  it('a free account gets 15 a month; Pro and a bonus month get 60', async () => {
    expect(await reserve(free)).toEqual({ status: 'reserved', scans_left: 14 });
    expect(await reserve(pro)).toEqual({ status: 'reserved', scans_left: 59 });
    expect(await reserve(bonus)).toEqual({ status: 'reserved', scans_left: 59 });
  });

  it('a free account stops at 15', async () => {
    await db.query('update public.accounts set ai_scans_used = 15 where user_id = $1', [free]);
    expect(await reserve(free)).toEqual({ status: 'quota_exceeded', limit: 15 });
    // Pro at the same count carries on.
    await db.query('update public.accounts set ai_scans_used = 15 where user_id = $1', [pro]);
    expect((await reserve(pro)).status).toBe('reserved');
    await db.query('update public.accounts set ai_scans_used = 0 where user_id in ($1, $2)', [free, pro]);
  });

  it('still only for the trip’s members', async () => {
    expect((await reserve(outsider)).status).toBe('not_member');
  });
});

describe('the switch', () => {
  it('back to Pro: free accounts are told it’s Pro; Pro and bonus months carry on', async () => {
    await setSwitch(`minimum_plan = 'pro'`);
    try {
      expect((await reserve(free)).status).toBe('pro_required');
      expect((await reserve(pro)).status).toBe('reserved');
      expect((await reserve(bonus)).status).toBe('reserved');
    } finally {
      await setSwitch(`minimum_plan = 'free'`);
    }
  });

  it('switched off: off for everyone, nothing charged', async () => {
    const before = await used(pro);
    await setSwitch('enabled = false');
    try {
      expect((await reserve(free)).status).toBe('unavailable');
      expect((await reserve(pro)).status).toBe('unavailable');
      expect(await used(pro)).toBe(before);
    } finally {
      await setSwitch('enabled = true');
    }
  });

  it('a missing switch is treated as Pro-only', async () => {
    await db.query(`delete from public.trip_feature_catalog where feature_key = 'ai_helpers'`);
    try {
      expect((await reserve(free)).status).toBe('pro_required');
      expect((await reserve(pro)).status).toBe('reserved');
    } finally {
      await db.query(`insert into public.trip_feature_catalog (feature_key, title, enabled, minimum_plan) values ('ai_helpers', 'AI helpers', true, 'free')`);
    }
  });
});

describe('checking back on a slow read', () => {
  it('working, then the result and what’s left this month', async () => {
    const r = id();
    const left = (await reserve(free, r)).scans_left;
    expect(await status(free, r)).toEqual({ status: 'working' });
    await finish(free, r, { merchant: 'Café' });
    expect(await status(free, r)).toEqual({ status: 'done', result: { merchant: 'Café' }, scans_left: left });
  });

  it('a failure is given back once, with its reason for the app to show', async () => {
    const r = id();
    const path = file();
    await reserve(free, r, path);
    const before = await used(free);
    expect(await fail(free, r, 'timeout', 'Reading the receipt took too long. Try again.')).toBe(true);
    expect(await fail(free, r, 'timeout', 'again')).toBe(false);
    expect(await used(free)).toBe(before - 1);
    expect(await status(free, r)).toEqual({ status: 'failed', code: 'timeout', message: 'Reading the receipt took too long. Try again.' });
    // Trying the same photo again starts afresh, with the old reason cleared.
    expect((await reserve(free, r, path)).status).toBe('reserved');
    expect(await status(free, r)).toEqual({ status: 'working' });
    await finish(free, r, { merchant: 'Bar' });
  });

  it('odd reasons are tidied: unknown codes become ai_error, empty messages a plain one', async () => {
    const r = id();
    await reserve(free, r);
    await fail(free, r, 'DROP TABLE', '   ');
    expect(await status(free, r)).toEqual({ status: 'failed', code: 'ai_error', message: 'Something went wrong. Try again.' });
  });

  it('a read whose function stopped is given back after 8 minutes, as too slow', async () => {
    const r = id();
    await reserve(free, r);
    const before = await used(free);
    await db.query(`update public.ai_scan_requests set created_at = now() - interval '9 minutes' where id = $1`, [r]);
    expect(await status(free, r)).toEqual({ status: 'failed', code: 'timeout', message: 'This took too long. Try again.' });
    expect(await used(free)).toBe(before - 1);
  });

  it('only your own requests; strangers and signed-out callers learn nothing', async () => {
    const r = id();
    await reserve(pro, r);
    await finish(pro, r, { merchant: 'Secret' });
    expect(await status(free, r)).toEqual({ status: 'unknown' });
    expect(await status(outsider, r)).toEqual({ status: 'unknown' });
    expect(await status(free, id())).toEqual({ status: 'unknown' });
    await expect(status(null, r)).rejects.toThrow(/permission denied/);
  });

  it('app users can’t reserve, fail or finish requests themselves', async () => {
    const r = id();
    await expect(as(db, free, (q) => q('select public.fail_ai_scan($1, $2, $3, $4)', [free, r, 'x', 'y']))).rejects.toThrow(/permission denied/);
    await expect(as(db, free, (q) => q('select public.ai_free_monthly_limit()'))).rejects.toThrow(/permission denied/);
    await expect(as(db, free, (q) => q('select public.reserve_ai_scan($1, $2, $3, $4, 60, 100)', [free, r, trip, file()]))).rejects.toThrow(/permission denied/);
  });
});
