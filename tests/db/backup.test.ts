/**
 * The nightly backup job (scripts/backup.cjs), end to end against a local
 * database and a stand-in S3 bucket: it dumps, uploads, checks the upload,
 * deletes backups older than 14 days, and the dump restores into an empty
 * database with the same data, rules and functions. A failed dump uploads
 * nothing and deletes nothing.
 *
 * Run: npm run test:db   (needs the postgresql-16 server and client binaries)
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

const run = promisify(execFile);
const ROOT = path.resolve(__dirname, '../..');
const PGBIN = process.env.PGBIN || '/usr/lib/postgresql/16/bin';
const BUCKET = 'tripley-backups';
const DAY = 86_400_000;

type Obj = { body: Buffer; lastModified: Date };
const objects = new Map<string, Obj>();
let server: http.Server;
let endpoint = '';
let db: Client;
let url = '';
const requests: string[] = [];

/** A path-style S3 bucket in memory: PUT, HEAD, DELETE and ListObjectsV2. */
function fakeS3(req: http.IncomingMessage, res: http.ServerResponse) {
  const u = new URL(req.url ?? '/', 'http://x');
  const [, bucket, ...rest] = u.pathname.split('/');
  const key = decodeURIComponent(rest.join('/'));
  requests.push(`${req.method} ${key || '(list)'}`);
  if (bucket !== BUCKET || !String(req.headers.authorization).startsWith('AWS4-HMAC-SHA256 Credential=TESTKEY/')) {
    res.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
    return;
  }
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    if (req.method === 'PUT') {
      const hash = crypto.createHash('sha256').update(body).digest('hex');
      if (hash !== req.headers['x-amz-content-sha256'] || Number(req.headers['content-length']) !== body.length) {
        res.writeHead(400).end('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>');
        return;
      }
      objects.set(key, { body, lastModified: new Date() });
      res.writeHead(200).end();
    } else if (req.method === 'HEAD') {
      const o = objects.get(key);
      if (!o) res.writeHead(404).end();
      else res.writeHead(200, { 'content-length': String(o.body.length) }).end();
    } else if (req.method === 'DELETE') {
      objects.delete(key);
      res.writeHead(204).end();
    } else if (req.method === 'GET' && u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') ?? '';
      const items = [...objects.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, o]) => `<Contents><Key>${k}</Key><LastModified>${o.lastModified.toISOString()}</LastModified><Size>${o.body.length}</Size></Contents>`);
      res.writeHead(200, { 'content-type': 'application/xml' }).end(`<ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`);
    } else {
      res.writeHead(400).end();
    }
  });
}

const backup = (databaseUrl: string) =>
  run('node', [path.join(ROOT, 'scripts/backup.cjs')], {
    env: {
      NODE_ENV: 'test',
      PATH: `${PGBIN}:${process.env.PATH}`,
      DATABASE_URL: databaseUrl,
      BACKUP_S3_ENDPOINT: endpoint,
      BACKUP_S3_BUCKET: BUCKET,
      BACKUP_S3_REGION: 'auto',
      BACKUP_S3_ACCESS_KEY_ID: 'TESTKEY',
      BACKUP_S3_SECRET_ACCESS_KEY: 'TESTSECRET',
      BACKUP_S3_URL_STYLE: 'path',
    },
  }).then(
    (r) => ({ code: 0, out: r.stdout + r.stderr }),
    (e: { code: number; stdout: string; stderr: string }) => ({ code: e.code, out: e.stdout + e.stderr }),
  );

beforeAll(async () => {
  db = await startDb('tripley_backup');
  const p = db as unknown as { host: string; port: number; database: string };
  url = `postgresql://postgres@localhost:${p.port}/${p.database}?host=${p.host}`;
  const ana = await createUser(db, 'Ana');
  const ben = await createUser(db, 'Ben');
  const trip = await createTrip(db, ana, [ben], 'Lisbon');
  await as(db, ana, (q) => q(`insert into public.feedback (message, screen) values ('Backups please', '/profile')`));
  await db.query(`update public.trips set starts_on = current_date, ends_on = current_date + 2 where id = $1`, [trip]);
  server = http.createServer(fakeS3);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await db?.query('drop database if exists tripley_backup_restored with (force)').catch(() => {});
  await db?.end();
  await new Promise((r) => server?.close(r));
});

describe('nightly backup', () => {
  it('a failed dump uploads nothing and deletes nothing, and doesn’t print the password', async () => {
    objects.set('db/tripley-2026-01-01T03-00-00Z.dump', { body: Buffer.from('old'), lastModified: new Date(Date.now() - 30 * DAY) });
    const p = db as unknown as { host: string; port: number };
    const r = await backup(`postgresql://postgres:hunter2@localhost:${p.port}/no_such_database?host=${p.host}`);
    expect(r.code).toBe(1);
    expect(r.out).toContain('backup_failed');
    expect(r.out).not.toContain('hunter2');
    expect([...objects.keys()]).toEqual(['db/tripley-2026-01-01T03-00-00Z.dump']);
  });

  it('dumps, uploads, checks the upload, then deletes backups older than 14 days', async () => {
    objects.set('db/tripley-2026-11-20T03-00-00Z.dump', { body: Buffer.from('recent'), lastModified: new Date(Date.now() - 3 * DAY) });
    objects.set('elsewhere/keep.dump', { body: Buffer.from('not ours'), lastModified: new Date(Date.now() - 60 * DAY) });
    requests.length = 0;
    const r = await backup(url);
    expect(r.code, r.out).toBe(0);
    const done = JSON.parse(r.out.split('\n').find((l) => l.includes('"backup_done"'))!);
    expect(done).toMatchObject({ deleted: 1, keep_days: 14 });
    expect(done.tables).toBeGreaterThan(20);
    expect(done.key).toMatch(/^db\/tripley-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.dump$/);
    expect([...objects.keys()].sort()).toEqual([done.key, 'db/tripley-2026-11-20T03-00-00Z.dump', 'elsewhere/keep.dump'].sort());
    expect(objects.get(done.key)!.body.length).toBe(done.bytes);
    // Upload first, check it, and only then tidy up.
    expect(requests).toEqual([`PUT ${done.key}`, `HEAD ${done.key}`, 'GET (list)', 'DELETE db/tripley-2026-01-01T03-00-00Z.dump']);
  });

  it('the backup restores into an empty database: same data, rules and functions', async () => {
    const [key] = [...objects.keys()].filter((k) => k.startsWith('db/tripley-') && !k.includes('2026-11-20'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-'));
    const file = path.join(dir, 'db.dump');
    fs.writeFileSync(file, objects.get(key)!.body);
    await db.query('drop database if exists tripley_backup_restored with (force)');
    await db.query('create database tripley_backup_restored');
    const p = db as unknown as { host: string; port: number };
    const env = { ...process.env, PGHOST: p.host, PGPORT: String(p.port), PGUSER: 'postgres', PGDATABASE: 'tripley_backup_restored' };
    await run(path.join(PGBIN, 'pg_restore'), ['--exit-on-error', '--dbname=tripley_backup_restored', file], { env });
    fs.rmSync(dir, { recursive: true, force: true });

    const restored = new Client({ host: p.host, port: p.port, user: 'postgres', database: 'tripley_backup_restored' });
    await restored.connect();
    try {
      const counts = `select (select count(*) from auth.users)::int as users, (select count(*) from public.trips)::int as trips,
        (select count(*) from public.trip_members)::int as members, (select count(*) from public.feedback)::int as feedback,
        (select count(*) from pg_policies)::int as policies, (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public')::int as functions`;
      const [before] = (await db.query(counts)).rows;
      const [after] = (await restored.query(counts)).rows;
      expect(after).toEqual(before);
      expect(after).toMatchObject({ users: 2, trips: 1, members: 2, feedback: 1 });
      // The rules still hold: a signed-in member sees the trip, anyone else doesn't.
      const member = (await restored.query('select user_id from public.trip_members limit 1')).rows[0].user_id;
      await restored.query('begin');
      await restored.query('set local role authenticated');
      await restored.query("select set_config('request.jwt.claim.sub', $1, true)", [member]);
      expect((await restored.query('select count(*)::int as n from public.trips')).rows[0].n).toBe(1);
      await restored.query("select set_config('request.jwt.claim.sub', $1, true)", [crypto.randomUUID()]);
      expect((await restored.query('select count(*)::int as n from public.trips')).rows[0].n).toBe(0);
      await restored.query('rollback');
    } finally {
      await restored.end();
    }
  });
});
