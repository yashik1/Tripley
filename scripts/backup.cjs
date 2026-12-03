/**
 * Nightly database backup (Railway service "backup", a cron job; see README,
 * "Backups"). Dumps the whole database with pg_dump (custom format,
 * compressed), checks the file reads back with pg_restore --list, uploads it
 * to the backup bucket, checks the upload's size, and only then deletes
 * backups older than BACKUP_KEEP_DAYS (14). The newest backup is never
 * deleted. Exits non-zero on any failure, so the run shows as failed.
 *
 * Env: DATABASE_URL, BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_REGION,
 *      BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY,
 *      BACKUP_KEEP_DAYS (14), BACKUP_PREFIX ("db/"), BACKUP_S3_URL_STYLE
 *      ("virtual", as Railway's buckets; "path" for a local test server).
 *
 * Then it backs up the uploaded files too (scripts/backup-files.cjs), when
 * STORAGE_S3_ENDPOINT and its keys are set.
 *
 * Logs never include the database URL or keys.
 */
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const files = require('./backup-files.cjs');
const s3 = require('./s3.cjs');

const run = promisify(execFile);
const DAY = 86_400_000;

/** "db/tripley-2026-11-23T03-00-00Z.dump" */
function backupKey(prefix, date) {
  return `${prefix}tripley-${date.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-')}.dump`;
}

/** Backups to delete: older than `keepDays`, never `newest` (just uploaded), only under `prefix`. */
function expired(objects, { prefix, keepDays, now, newest }) {
  const cutoff = now.getTime() - keepDays * DAY;
  return objects
    .filter((o) => o.key.startsWith(prefix) && o.key !== newest && o.key.endsWith('.dump'))
    .filter((o) => {
      const t = Date.parse(o.lastModified);
      return Number.isFinite(t) && t < cutoff;
    })
    .map((o) => o.key);
}

/** libpq's variables for a postgresql:// URL. */
function pgEnv(url) {
  const u = new URL(url);
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('DATABASE_URL must be a postgresql:// URL.');
  const sslmode = u.searchParams.get('sslmode');
  return {
    // ?host=/run/postgresql (a socket directory) wins over the URL's host, as in libpq.
    PGHOST: u.searchParams.get('host') || u.hostname,
    PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, '')) || 'postgres',
    ...(sslmode ? { PGSSLMODE: sslmode } : {}),
  };
}

function env(name, fallback) {
  const v = (process.env[name] ?? '').trim();
  if (v) return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} is not set.`);
}

const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));

async function main() {
  const started = Date.now();
  const prefix = env('BACKUP_PREFIX', 'db/');
  const keepDays = Math.max(1, Number(env('BACKUP_KEEP_DAYS', '14')) || 14);
  const url = env('DATABASE_URL');
  const bucket = s3.client({
    endpoint: env('BACKUP_S3_ENDPOINT'),
    bucket: env('BACKUP_S3_BUCKET'),
    region: env('BACKUP_S3_REGION', 'auto'),
    accessKeyId: env('BACKUP_S3_ACCESS_KEY_ID'),
    secretAccessKey: env('BACKUP_S3_SECRET_ACCESS_KEY'),
    urlStyle: env('BACKUP_S3_URL_STYLE', 'virtual'),
  });

  const now = new Date();
  const key = backupKey(prefix, now);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-'));
  const file = path.join(dir, 'db.dump');
  try {
    const { stdout: version } = await run('pg_dump', ['--version']);
    log('backup_start', { key, pg_dump: version.trim() });
    // The connection goes in libpq's variables, not the arguments, so the password never shows in a process list or an error.
    await run('pg_dump', ['--format=custom', '--compress=6', `--file=${file}`], { env: { ...process.env, ...pgEnv(url) }, maxBuffer: 16 * 1024 * 1024 });
    const bytes = fs.statSync(file).size;
    if (bytes < 1024) throw new Error(`The dump is suspiciously small (${bytes} bytes).`);
    const { stdout: toc } = await run('pg_restore', ['--list', file], { maxBuffer: 64 * 1024 * 1024 });
    const tables = (toc.match(/ TABLE DATA /g) || []).length;
    if (!tables) throw new Error('The dump has no table data.');

    await bucket.putFile(key, file);
    const stored = await bucket.size(key);
    if (stored !== bytes) throw new Error(`The upload is ${stored} bytes, the dump ${bytes}.`);

    const old = expired(await bucket.list(prefix), { prefix, keepDays, now, newest: key });
    for (const k of old) await bucket.remove(k);
    log('backup_done', { key, bytes, tables, deleted: old.length, keep_days: keepDays, ms: Date.now() - started });

    // Uploaded files (scripts/backup-files.cjs), once Storage's S3 settings are given.
    const storage = files.storageConfig();
    if (!storage) {
      log('files_skipped', { reason: 'STORAGE_S3_ENDPOINT is not set' });
    } else {
      const result = await files.mirrorFiles({ source: files.storageSource(storage), target: bucket, keepDays, now });
      log('files_done', { ...result, ms: Date.now() - started });
      if (result.mismatched) throw new Error(`${result.mismatched} saved file(s) don't match the original.`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch((e) => {
    // pg_dump's own message (stderr) says what went wrong; it doesn't contain the password.
    log('backup_failed', { message: String(e.stderr || e.message || e).slice(0, 500) });
    process.exit(1);
  });
}

module.exports = { backupKey, expired, pgEnv };
