/**
 * Backups of uploaded files (trip photos, receipts, booking documents,
 * feedback screenshots), next to the nightly database dump (scripts/backup.cjs).
 *
 * Files live in Supabase Storage (on the `storage` service's volume), which
 * speaks the S3 protocol. Every night the job:
 *  - copies each file that's new or changed (by ETag) into the backup bucket
 *    under files/objects/<bucket>/<path>, and records it in files/manifest.json;
 *  - keeps the copy of a file that was deleted for BACKUP_KEEP_DAYS (14), like
 *    the database dumps, then deletes it too (so a deleted account's files are
 *    gone from backups within 14 days);
 *  - checks a random sample of copies byte for byte against the originals.
 *
 * Restoring (after restoring the database dump; see README, "Backups"):
 *   node scripts/backup-files.cjs restore [--bucket <name>] [--dry-run]
 * copies every saved file back into Storage, skipping ones that are already
 * there unchanged. Same environment as the backup job.
 *
 * Env: STORAGE_S3_ENDPOINT (e.g. http://storage.railway.internal:5000/s3),
 *      STORAGE_S3_REGION, STORAGE_S3_ACCESS_KEY_ID, STORAGE_S3_SECRET_ACCESS_KEY,
 *      STORAGE_S3_PUBLIC_URL (Storage's own STORAGE_PUBLIC_URL, when it has one:
 *      Storage then checks signatures against that host, not the private one),
 *      and the BACKUP_S3_* settings of the backup bucket.
 * Logs never include keys, and name files only by count.
 */
const crypto = require('node:crypto');

const s3 = require('./s3.cjs');

const DAY = 86_400_000;
const PREFIX = 'files/';
const MANIFEST = `${PREFIX}manifest.json`;
const backupKeyFor = (bucket, key) => `${PREFIX}objects/${bucket}/${key}`;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** The source side: Storage's buckets, as S3 clients (path style). */
function storageSource({ endpoint, region, accessKeyId, secretAccessKey, signingHost, fetchImpl = fetch }) {
  const make = (bucket) => s3.client({ endpoint, bucket, region, accessKeyId, secretAccessKey, urlStyle: 'path', signingHost, fetchImpl });
  return { buckets: () => make('').buckets(), bucket: make };
}

/**
 * Brings the backup bucket's copy of the files up to date.
 * `source`: { buckets(), bucket(name) → { list(prefix), get(key), put(key, bytes, type) } };
 * `target`: the backup bucket client.
 */
async function mirrorFiles({ source, target, keepDays = 14, now = new Date(), sample = 10, random = Math.random }) {
  const saved = await target.get(MANIFEST);
  const manifest = saved ? JSON.parse(saved.bytes.toString('utf8')) : { files: {} };
  const files = manifest.files || {};
  const seen = new Set();
  let copied = 0;
  let unchanged = 0;

  for (const bucket of await source.buckets()) {
    const src = source.bucket(bucket);
    for (const obj of await src.list('')) {
      if (!obj.key || obj.key.endsWith('/')) continue;
      const id = `${bucket}/${obj.key}`;
      seen.add(id);
      const had = files[id];
      if (had && !had.deletedAt && had.etag && had.etag === obj.etag && had.size === obj.size) {
        unchanged += 1;
        continue;
      }
      const file = await src.get(obj.key);
      if (!file) continue; // deleted between the list and the read
      await target.put(backupKeyFor(bucket, obj.key), file.bytes, file.type);
      files[id] = { etag: obj.etag, size: file.bytes.length, type: file.type, sha256: sha256(file.bytes), savedAt: now.toISOString() };
      copied += 1;
    }
  }

  // Files no longer in Storage: kept for keepDays, then removed from the backup too.
  let marked = 0;
  let removed = 0;
  for (const [id, entry] of Object.entries(files)) {
    if (seen.has(id)) continue;
    if (!entry.deletedAt) {
      entry.deletedAt = now.toISOString();
      marked += 1;
    } else if (now.getTime() - Date.parse(entry.deletedAt) > keepDays * DAY) {
      const slash = id.indexOf('/');
      await target.remove(backupKeyFor(id.slice(0, slash), id.slice(slash + 1)));
      delete files[id];
      removed += 1;
    }
  }
  await target.put(MANIFEST, Buffer.from(JSON.stringify({ updatedAt: now.toISOString(), files })), 'application/json');

  // A random sample of the saved copies, compared byte for byte with the originals.
  const live = Object.entries(files).filter(([, e]) => !e.deletedAt);
  const picks = [];
  const want = Math.min(sample, live.length);
  for (let i = 0; i < want; i += 1) {
    const [id] = live.splice(Math.floor(random() * live.length), 1)[0];
    picks.push(id);
  }
  const mismatched = [];
  for (const id of picks) {
    const slash = id.indexOf('/');
    const [bucket, key] = [id.slice(0, slash), id.slice(slash + 1)];
    const [copy, original] = await Promise.all([target.get(backupKeyFor(bucket, key)), source.bucket(bucket).get(key)]);
    if (!original) continue; // deleted since the copy: nothing to compare
    if (!copy || sha256(copy.bytes) !== sha256(original.bytes)) mismatched.push(id);
  }
  return { files: Object.keys(files).length, copied, unchanged, markedDeleted: marked, removed, checked: picks.length, mismatched: mismatched.length };
}

/** Copies the saved files back into Storage (all, or one bucket); skips ones already there unchanged. */
async function restoreFiles({ source, target, bucket = null, dryRun = false }) {
  const saved = await target.get(MANIFEST);
  if (!saved) throw new Error('No file backup found (files/manifest.json is missing).');
  const files = JSON.parse(saved.bytes.toString('utf8')).files || {};
  let restored = 0;
  let skipped = 0;
  for (const [id, entry] of Object.entries(files)) {
    const slash = id.indexOf('/');
    const [b, key] = [id.slice(0, slash), id.slice(slash + 1)];
    if (bucket && b !== bucket) continue;
    const there = await source.bucket(b).get(key);
    if (there && sha256(there.bytes) === entry.sha256) {
      skipped += 1;
      continue;
    }
    if (!dryRun) {
      const copy = await target.get(backupKeyFor(b, key));
      if (!copy) throw new Error(`A saved file is missing from the backup bucket (${b}).`);
      await source.bucket(b).put(key, copy.bytes, entry.type || copy.type);
    }
    restored += 1;
  }
  return { restored, skipped, dryRun };
}

function storageConfig(env = process.env) {
  const endpoint = (env.STORAGE_S3_ENDPOINT || '').trim();
  if (!endpoint) return null;
  // Storage with STORAGE_PUBLIC_URL set checks signatures against that URL's host.
  const publicUrl = (env.STORAGE_S3_PUBLIC_URL || '').trim();
  let signingHost;
  if (publicUrl) {
    try {
      signingHost = new URL(publicUrl).host;
    } catch {
      throw new Error('STORAGE_S3_PUBLIC_URL is not a URL.');
    }
  }
  return {
    endpoint,
    region: (env.STORAGE_S3_REGION || 'local').trim(),
    accessKeyId: (env.STORAGE_S3_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (env.STORAGE_S3_SECRET_ACCESS_KEY || '').trim(),
    signingHost,
  };
}

function backupBucket(env = process.env) {
  const need = (name) => {
    const v = (env[name] || '').trim();
    if (!v) throw new Error(`${name} is not set.`);
    return v;
  };
  return s3.client({
    endpoint: need('BACKUP_S3_ENDPOINT'),
    bucket: need('BACKUP_S3_BUCKET'),
    region: (env.BACKUP_S3_REGION || 'auto').trim(),
    accessKeyId: need('BACKUP_S3_ACCESS_KEY_ID'),
    secretAccessKey: need('BACKUP_S3_SECRET_ACCESS_KEY'),
    urlStyle: (env.BACKUP_S3_URL_STYLE || 'virtual').trim(),
  });
}

if (require.main === module) {
  const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));
  const args = process.argv.slice(2);
  (async () => {
    if (args[0] !== 'restore') throw new Error('Usage: node scripts/backup-files.cjs restore [--bucket <name>] [--dry-run]');
    const config = storageConfig();
    if (!config) throw new Error('STORAGE_S3_ENDPOINT is not set.');
    const at = args.indexOf('--bucket');
    const result = await restoreFiles({ source: storageSource(config), target: backupBucket(), bucket: at >= 0 ? args[at + 1] : null, dryRun: args.includes('--dry-run') });
    log('files_restore_done', result);
  })().catch((e) => {
    log('files_restore_failed', { message: String(e.message || e).slice(0, 300) });
    process.exit(1);
  });
}

module.exports = { mirrorFiles, restoreFiles, storageSource, storageConfig, backupBucket, backupKeyFor, MANIFEST };
