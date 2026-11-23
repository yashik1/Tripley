/**
 * Push delivery from the database (migration 20261207000000_push_delivery):
 * a trigger asks the send-push function for each new notification (with
 * pg_net; a stand-in records the calls here), and the function's claim
 * pushes each notification at most once.
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createUser, startDb } from './helpers';

let db: Client;
let ana: string;

const notify = async (title = 'Hello') =>
  (await db.query(`insert into public.notifications (user_id, kind, title, body) values ($1, 'test', $2, 'Body') returning id`, [ana, title])).rows[0].id as string;
const claim = (id: string) => as(db, 'service_role', (q) => q('select * from public.claim_notification_push($1)', [id])).then((r) => r.rows);
const calls = async () => (await db.query('select url, body from net_calls order by n')).rows as { url: string; body: { id: string } }[];

beforeAll(async () => {
  db = await startDb('tripley_push');
  ana = await createUser(db, 'Ana');
});

afterAll(async () => {
  await db?.end();
});

describe('push delivery', () => {
  it('no function address yet: notifications are kept and nothing is asked', async () => {
    const id = await notify();
    expect((await db.query('select count(*)::int as n from public.notifications where id = $1', [id])).rows[0].n).toBe(1);
    expect((await db.query(`select function_url from public.push_settings`)).rows).toEqual([{ function_url: null }]);
  });

  it('with an address but no pg_net: still no error', async () => {
    await db.query(`update public.push_settings set function_url = 'http://functions.railway.internal:9000/send-push'`);
    await expect(notify()).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });

  it('with pg_net: each new notification asks the function, with its id only', async () => {
    // A stand-in for pg_net's net.http_post that records each call.
    await db.query(`create schema if not exists net`);
    await db.query(`create table if not exists net_calls (n serial, url text, body jsonb, headers jsonb)`);
    await db.query(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language sql as $$ insert into public.net_calls (url, body, headers) values (url, body, headers) returning n::bigint $$`);
    const id = await notify('Cleo arrived');
    expect(await calls()).toEqual([{ url: 'http://functions.railway.internal:9000/send-push', body: { id } }]);
  });

  it('a failing call never loses the notification', async () => {
    await db.query(`create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language plpgsql as $$ begin raise exception 'queue full'; end $$`);
    await expect(notify('Still saved')).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });

  it('the function claims a notification once; then it is marked pushed', async () => {
    const id = await notify('Once');
    expect(await claim(id)).toEqual([{ id, user_id: ana, kind: 'test', title: 'Once', body: 'Body', data: {} }]);
    expect(await claim(id)).toEqual([]);
    expect((await db.query('select pushed_at is not null as pushed from public.notifications where id = $1', [id])).rows[0].pushed).toBe(true);
  });

  it('nothing older than an hour, and nothing unknown', async () => {
    const id = await notify('Old');
    await db.query(`update public.notifications set created_at = now() - interval '2 hours' where id = $1`, [id]);
    expect(await claim(id)).toEqual([]);
    expect(await claim('00000000-0000-4000-8000-000000000000')).toEqual([]);
  });

  it('only the functions may claim; nobody signed in reads the settings', async () => {
    const id = await notify('Mine');
    await expect(as(db, ana, (q) => q('select * from public.claim_notification_push($1)', [id]))).rejects.toThrow(/permission denied/);
    await expect(as(db, ana, (q) => q('select * from public.push_settings'))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (q) => q('select * from public.claim_notification_push($1)', [id]))).rejects.toThrow(/permission denied/);
  });
});
