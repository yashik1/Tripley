import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { signV4, parseList, client } = require('../../scripts/s3.cjs');
const { backupKey, expired, pgEnv } = require('../../scripts/backup.cjs');

// AWS's own examples for Signature Version 4 with S3 (the published keys, date and signatures).
const AWS = { region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', date: new Date('2013-05-24T00:00:00Z') };
const sig = (h: { authorization: string }) => /Signature=([0-9a-f]+)/.exec(h.authorization)![1];

describe('S3 signing (AWS Signature Version 4)', () => {
  it('matches AWS’s GET Object example', () => {
    const h = signV4({ ...AWS, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { Range: 'bytes=0-9' } });
    expect(h.authorization).toContain('Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request');
    expect(h.authorization).toContain('SignedHeaders=host;range;x-amz-content-sha256;x-amz-date');
    expect(sig(h)).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    expect(h['x-amz-date']).toBe('20130524T000000Z');
  });

  it('matches AWS’s list objects example (query string sorted and encoded)', () => {
    const h = signV4({ ...AWS, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/', query: { prefix: 'J', 'max-keys': 2 } });
    expect(sig(h)).toBe('34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });
});

describe('list answers', () => {
  it('keys, sizes and dates; the next page’s token when cut short', () => {
    const xml = `<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>
      <Contents><Key>db/a&amp;b.dump</Key><LastModified>2026-11-01T03:00:00.000Z</LastModified><Size>123</Size></Contents>
      <Contents><Key>db/c.dump</Key><LastModified>2026-11-02T03:00:00.000Z</LastModified><Size>456</Size></Contents>
      <NextContinuationToken>tok/1=</NextContinuationToken></ListBucketResult>`;
    expect(parseList(xml)).toEqual({
      objects: [
        { key: 'db/a&b.dump', size: 123, lastModified: '2026-11-01T03:00:00.000Z', etag: '' },
        { key: 'db/c.dump', size: 456, lastModified: '2026-11-02T03:00:00.000Z', etag: '' },
      ],
      next: 'tok/1=',
    });
    expect(parseList('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>')).toEqual({ objects: [], next: undefined });
  });
});

describe('the backup job', () => {
  it('names backups by time, sortable and without colons', () => {
    expect(backupKey('db/', new Date('2026-11-23T03:00:05.123Z'))).toBe('db/tripley-2026-11-23T03-00-05Z.dump');
  });

  it('deletes backups older than 14 days, never the newest, nothing outside its folder', () => {
    const now = new Date('2026-11-23T03:00:00Z');
    const at = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    const objects = [
      { key: 'db/tripley-old.dump', lastModified: at(15) },
      { key: 'db/tripley-edge.dump', lastModified: at(13.9) },
      { key: 'db/tripley-new.dump', lastModified: at(0) },
      { key: 'other/keep.dump', lastModified: at(40) },
      { key: 'db/notes.txt', lastModified: at(40) },
      { key: 'db/tripley-bad-date.dump', lastModified: 'yesterday' },
    ];
    expect(expired(objects, { prefix: 'db/', keepDays: 14, now, newest: 'db/tripley-new.dump' })).toEqual(['db/tripley-old.dump']);
    // Even a very old "newest" stays (the clock or the bucket could be wrong).
    expect(expired([{ key: 'db/x.dump', lastModified: at(100) }], { prefix: 'db/', keepDays: 14, now, newest: 'db/x.dump' })).toEqual([]);
  });

  it('turns the database URL into libpq’s variables (the password never goes on the command line)', () => {
    expect(pgEnv('postgresql://postgres:p%40ss@db.railway.internal:5432/postgres?sslmode=disable')).toEqual({
      PGHOST: 'db.railway.internal',
      PGPORT: '5432',
      PGUSER: 'postgres',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'postgres',
      PGSSLMODE: 'disable',
    });
    expect(pgEnv('postgresql://postgres@localhost:54329/tripley_x?host=/tmp/pg')).toMatchObject({ PGHOST: '/tmp/pg', PGPORT: '54329', PGDATABASE: 'tripley_x' });
    expect(() => pgEnv('mysql://x@y/z')).toThrow(/postgresql/);
  });
});

describe('the S3 client', () => {
  it('virtual-hosted URLs, as Railway’s buckets; errors say S3’s code, not the keys', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchImpl = async (url: string, init: { method: string }) => {
      calls.push({ url, method: init.method });
      if (init.method === 'DELETE') return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
      if (init.method === 'HEAD') return new Response(null, { status: 404 });
      return new Response('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>', { status: 200 });
    };
    const c = client({ endpoint: 'https://t3.storageapi.dev', bucket: 'tripley-backups', region: 'auto', accessKeyId: 'AK', secretAccessKey: 'SECRET', fetchImpl });
    expect(await c.list('db/')).toEqual([]);
    expect(await c.size('db/x.dump')).toBeNull();
    await expect(c.remove('db/x.dump')).rejects.toThrow('S3 DELETE db/x.dump: 403 AccessDenied');
    await expect(c.remove('db/x.dump')).rejects.not.toThrow(/SECRET/);
    expect(calls[0].url).toBe('https://tripley-backups.t3.storageapi.dev/?list-type=2&prefix=db%2F');
    expect(calls[1].url).toBe('https://tripley-backups.t3.storageapi.dev/db/x.dump');
  });
});
