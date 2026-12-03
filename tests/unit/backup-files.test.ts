/** Backups of uploaded files (scripts/backup-files.cjs) and the S3 client parts they use. */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const req = createRequire(import.meta.url);
const { mirrorFiles, restoreFiles, storageConfig, MANIFEST } = req('../../scripts/backup-files.cjs');
const s3 = req('../../scripts/s3.cjs');

type Obj = { bytes: Buffer; type: string; etag: string };
const etagOf = (b: Buffer) => req('node:crypto').createHash('md5').update(b).digest('hex');

/** One in-memory S3 bucket: list (with ETags), get, put, remove. */
function memBucket(initial: Record<string, string> = {}) {
  const objects = new Map<string, Obj>();
  const put = async (key: string, bytes: Buffer | string, type = 'application/octet-stream') => {
    const b = Buffer.from(bytes);
    objects.set(key, { bytes: b, type, etag: etagOf(b) });
    return b.length;
  };
  for (const [k, v] of Object.entries(initial)) void put(k, v, 'image/jpeg');
  return {
    objects,
    put,
    list: async (prefix: string) => [...objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.bytes.length, etag: o.etag })),
    get: async (key: string) => (objects.has(key) ? { bytes: objects.get(key)!.bytes, type: objects.get(key)!.type } : null),
    remove: async (key: string) => void objects.delete(key),
  };
}

function storage(buckets: Record<string, ReturnType<typeof memBucket>>) {
  return { buckets: async () => Object.keys(buckets), bucket: (name: string) => buckets[name] };
}

const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n, 3, 17));

describe('backing up uploaded files', () => {
  it('copies every file, then only new or changed ones, and checks a sample byte for byte', async () => {
    const photos = memBucket({ 'trip1/a.jpg': 'AAA', 'trip1/b.jpg': 'BBB' });
    const receipts = memBucket({ 'trip1/r.jpg': 'RRR' });
    const src = storage({ 'trip-photos': photos, receipts });
    const target = memBucket();

    const first = await mirrorFiles({ source: src, target, now: day(0) });
    expect(first).toMatchObject({ files: 3, copied: 3, unchanged: 0, checked: 3, mismatched: 0 });
    expect(target.objects.get('files/objects/trip-photos/trip1/a.jpg')?.bytes.toString()).toBe('AAA');
    expect(target.objects.get('files/objects/receipts/trip1/r.jpg')?.type).toBe('image/jpeg');

    await photos.put('trip1/a.jpg', 'AAA-edited', 'image/jpeg');
    await photos.put('trip1/c.jpg', 'CCC', 'image/jpeg');
    const second = await mirrorFiles({ source: src, target, now: day(1) });
    expect(second).toMatchObject({ files: 4, copied: 2, unchanged: 2 });
    expect(target.objects.get('files/objects/trip-photos/trip1/a.jpg')?.bytes.toString()).toBe('AAA-edited');
  });

  it('keeps a deleted file’s copy for 14 days, then deletes it from the backup too', async () => {
    const photos = memBucket({ 'trip1/a.jpg': 'AAA', 'trip1/gone.jpg': 'GONE' });
    const src = storage({ 'trip-photos': photos });
    const target = memBucket();
    await mirrorFiles({ source: src, target, now: day(0) });
    photos.objects.delete('trip1/gone.jpg');

    expect(await mirrorFiles({ source: src, target, now: day(1) })).toMatchObject({ markedDeleted: 1, removed: 0 });
    expect(target.objects.has('files/objects/trip-photos/trip1/gone.jpg')).toBe(true);
    expect(await mirrorFiles({ source: src, target, now: day(10) })).toMatchObject({ markedDeleted: 0, removed: 0 });
    expect(await mirrorFiles({ source: src, target, now: day(16) })).toMatchObject({ removed: 1, files: 1 });
    expect(target.objects.has('files/objects/trip-photos/trip1/gone.jpg')).toBe(false);
    const manifest = JSON.parse(target.objects.get(MANIFEST)!.bytes.toString());
    expect(Object.keys(manifest.files)).toEqual(['trip-photos/trip1/a.jpg']);
  });

  it('a damaged copy is caught by the sample check', async () => {
    const photos = memBucket({ 'trip1/a.jpg': 'AAA' });
    const target = memBucket();
    await mirrorFiles({ source: storage({ 'trip-photos': photos }), target, now: day(0) });
    // The copy goes bad, but the manifest still says it's current.
    target.objects.get('files/objects/trip-photos/trip1/a.jpg')!.bytes = Buffer.from('XXX');
    expect(await mirrorFiles({ source: storage({ 'trip-photos': photos }), target, now: day(1) })).toMatchObject({ checked: 1, mismatched: 1 });
  });

  it('restores files that are missing or different, and leaves good ones alone', async () => {
    const photos = memBucket({ 'trip1/a.jpg': 'AAA', 'trip1/b.jpg': 'BBB' });
    const src = storage({ 'trip-photos': photos, receipts: memBucket({ 'trip1/r.jpg': 'RRR' }) });
    const target = memBucket();
    await mirrorFiles({ source: src, target, now: day(0) });

    // Disaster: one photo lost, one corrupted.
    photos.objects.delete('trip1/a.jpg');
    await photos.put('trip1/b.jpg', 'corrupt');
    expect(await restoreFiles({ source: src, target, dryRun: true })).toEqual({ restored: 2, skipped: 1, dryRun: true });
    expect(photos.objects.has('trip1/a.jpg')).toBe(false);
    expect(await restoreFiles({ source: src, target, bucket: 'trip-photos' })).toEqual({ restored: 2, skipped: 0, dryRun: false });
    expect(photos.objects.get('trip1/a.jpg')?.bytes.toString()).toBe('AAA');
    expect(photos.objects.get('trip1/b.jpg')?.bytes.toString()).toBe('BBB');
    await expect(restoreFiles({ source: src, target: memBucket() })).rejects.toThrow(/No file backup/);
  });
});

describe('the S3 client against Storage’s S3 endpoint', () => {
  it('path-style addresses keep the endpoint’s path; buckets and ETags are read', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchImpl = async (url: string, init: { method: string }) => {
      calls.push({ url, method: init.method });
      if (url.endsWith('/s3/')) return new Response('<ListAllMyBucketsResult><Buckets><Bucket><Name>trip-photos</Name></Bucket><Bucket><Name>receipts</Name></Bucket></Buckets></ListAllMyBucketsResult>');
      if (url.includes('list-type=2')) return new Response('<ListBucketResult><Contents><Key>trip1/a.jpg</Key><Size>3</Size><ETag>&quot;abc123&quot;</ETag></Contents><IsTruncated>false</IsTruncated></ListBucketResult>');
      if (init.method === 'GET') return new Response('AAA', { headers: { 'content-type': 'image/jpeg' } });
      return new Response('', { status: 200 });
    };
    const c = s3.client({ endpoint: 'http://storage.railway.internal:5000/s3', bucket: 'trip-photos', region: 'local', accessKeyId: 'k', secretAccessKey: 's', urlStyle: 'path', fetchImpl });
    expect(await c.buckets()).toEqual(['trip-photos', 'receipts']);
    expect(await c.list('')).toEqual([{ key: 'trip1/a.jpg', size: 3, lastModified: '', etag: 'abc123' }]);
    expect(await c.get('trip1/a.jpg')).toMatchObject({ type: 'image/jpeg' });
    await c.put('trip1/b.jpg', Buffer.from('BBB'), 'image/jpeg');
    expect(calls.map((x) => `${x.method} ${x.url.split('?')[0]}`)).toEqual([
      'GET http://storage.railway.internal:5000/s3/',
      'GET http://storage.railway.internal:5000/s3/trip-photos',
      'GET http://storage.railway.internal:5000/s3/trip-photos/trip1/a.jpg',
      'PUT http://storage.railway.internal:5000/s3/trip-photos/trip1/b.jpg',
    ]);
  });
});

describe('signing for Storage’s public host', () => {
  it('connects on the private network but signs for STORAGE_S3_PUBLIC_URL’s host', async () => {
    const config = storageConfig({
      STORAGE_S3_ENDPOINT: 'http://storage.railway.internal:5000/s3',
      STORAGE_S3_PUBLIC_URL: 'https://api.example.test/storage/v1',
      STORAGE_S3_REGION: 'local',
      STORAGE_S3_ACCESS_KEY_ID: 'k',
      STORAGE_S3_SECRET_ACCESS_KEY: 's',
    });
    expect(config).toMatchObject({ signingHost: 'api.example.test' });
    let sent: { url: string; headers: Record<string, string> } | null = null;
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      sent = { url, headers: init.headers };
      return new Response('<ListAllMyBucketsResult><Buckets></Buckets></ListAllMyBucketsResult>');
    };
    const c = s3.client({ ...config, bucket: '', urlStyle: 'path', fetchImpl });
    await c.buckets();
    expect(sent!.url).toBe('http://storage.railway.internal:5000/s3/');
    // The signature a server checking against the public host works out.
    const date = new Date(sent!.headers['x-amz-date'].replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
    const expected = s3.signV4({ method: 'GET', host: 'api.example.test', path: '/s3/', region: 'local', accessKeyId: 'k', secretAccessKey: 's', date });
    expect(sent!.headers.authorization).toBe(expected.authorization);
    const privateHost = s3.signV4({ method: 'GET', host: 'storage.railway.internal:5000', path: '/s3/', region: 'local', accessKeyId: 'k', secretAccessKey: 's', date });
    expect(sent!.headers.authorization).not.toBe(privateHost.authorization);
  });

  it('without a public URL it signs for the address it connects to; a bad URL is refused', () => {
    expect(storageConfig({ STORAGE_S3_ENDPOINT: 'http://storage:5000/s3' })?.signingHost).toBeUndefined();
    expect(() => storageConfig({ STORAGE_S3_ENDPOINT: 'http://storage:5000/s3', STORAGE_S3_PUBLIC_URL: 'not a url' })).toThrow(/not a URL/);
  });
});
