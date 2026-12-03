/**
 * A very small S3 client for the backup job (scripts/backup.cjs): put, head,
 * list and delete, signed with AWS Signature Version 4. Only Node's own
 * modules, so the backup image needs no npm install. Virtual-hosted URLs
 * (https://<bucket>.<endpoint host>/<key>), as Railway's buckets use.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const { Readable } = require('node:stream');

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/** RFC 3986 encoding, as SigV4 wants it (keeps "/" in paths when asked). */
function encode(s, keepSlash = false) {
  const out = encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return keepSlash ? out.replace(/%2F/g, '/') : out;
}

/**
 * Signs a request. Returns the headers to send (the given ones plus
 * x-amz-date, x-amz-content-sha256 and Authorization).
 *   method, host, path ("/key"), query ({name: value}), headers ({name: value}),
 *   payloadHash (hex sha256 of the body), region, accessKeyId, secretAccessKey, date (Date)
 */
function signV4({ method, host, path, query = {}, headers = {}, payloadHash = EMPTY_SHA256, region, accessKeyId, secretAccessKey, date = new Date() }) {
  const amzDate = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const all = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(all).sort();
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encode(k)}=${encode(String(query[k]))}`)
    .join('&');
  const canonical = [method, encode(path, true), canonicalQuery, names.map((n) => `${n}:${all[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex');
  const { host: _host, ...rest } = all;
  return { ...rest, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

/** The keys, sizes and dates in a ListObjectsV2 answer, and the token for the next page. */
function parseList(xml) {
  const tag = (s, name) => (new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(s) || [])[1];
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    key: unescape(tag(m[1], 'Key') || ''),
    size: Number(tag(m[1], 'Size') || 0),
    lastModified: tag(m[1], 'LastModified') || '',
    etag: unescape(tag(m[1], 'ETag') || '').replace(/"/g, ''),
  }));
  const truncated = tag(xml, 'IsTruncated') === 'true';
  return { objects, next: truncated ? tag(xml, 'NextContinuationToken') : undefined };
}

/** The bucket names in a ListBuckets answer. */
function parseBuckets(xml) {
  return [...xml.matchAll(/<Bucket>[\s\S]*?<Name>([^<]+)<\/Name>[\s\S]*?<\/Bucket>/g)].map((m) => m[1]);
}

/**
 * urlStyle "virtual" (Railway's): https://<bucket>.<endpoint host>/<key>;
 * "path": <endpoint>/<bucket>/<key> (local test servers, and Supabase
 * Storage's S3 endpoint, whose address has a path: http://storage:5000/s3).
 * `signingHost`: sign for this host instead of the endpoint's (see below).
 */
function client({ endpoint, bucket, region, accessKeyId, secretAccessKey, urlStyle = 'virtual', signingHost, fetchImpl = fetch }) {
  const base = new URL(endpoint);
  const virtual = urlStyle !== 'path';
  const host = virtual ? `${bucket}.${base.host}` : base.host;
  // The host the server checks signatures against, when it isn't the one we connect to:
  // Supabase Storage with STORAGE_PUBLIC_URL set uses that URL's host, even for
  // requests that reach it on the private network.
  const signAs = signingHost || host;
  const root = virtual ? '' : base.pathname.replace(/\/+$/, '');
  // `unsigned` headers (Content-Length) are sent but not signed: fetch may set them itself.
  const send = async (method, key, { query = {}, headers = {}, unsigned = {}, payloadHash, body, noBucket = false } = {}) => {
    const path = noBucket ? `${root}/` : virtual ? `/${key}` : `${root}/${bucket}${key ? `/${key}` : ''}`;
    const signed = signV4({ method, host: signAs, path, query, headers, payloadHash, region, accessKeyId, secretAccessKey });
    const qs = Object.keys(query).length ? `?${Object.keys(query).sort().map((k) => `${encode(k)}=${encode(String(query[k]))}`).join('&')}` : '';
    const res = await fetchImpl(`${base.protocol}//${host}${encode(path, true)}${qs}`, {
      method,
      headers: { ...signed, ...unsigned },
      body,
      ...(body ? { duplex: 'half' } : {}),
    });
    if (!res.ok && !(method === 'HEAD' && res.status === 404)) {
      const text = await res.text().catch(() => '');
      throw new Error(`S3 ${method} ${key || '(list)'}: ${res.status} ${(/<Code>([^<]+)<\/Code>/.exec(text) || [])[1] || text.slice(0, 120)}`);
    }
    return res;
  };
  return {
    /** Uploads a file from disk (streamed; the hash is worked out first). */
    async putFile(key, file, contentType = 'application/octet-stream') {
      const hash = crypto.createHash('sha256');
      for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
      const size = fs.statSync(file).size;
      await send('PUT', key, {
        headers: { 'content-type': contentType },
        unsigned: { 'content-length': String(size) },
        payloadHash: hash.digest('hex'),
        body: Readable.toWeb(fs.createReadStream(file)),
      });
      return size;
    },
    /** The object's size, or null when it isn't there. */
    async size(key) {
      const res = await send('HEAD', key);
      return res.status === 404 ? null : Number(res.headers.get('content-length'));
    },
    async list(prefix) {
      const out = [];
      let token;
      do {
        const res = await send('GET', '', { query: { 'list-type': 2, prefix, ...(token ? { 'continuation-token': token } : {}) } });
        const page = parseList(await res.text());
        out.push(...page.objects);
        token = page.next;
      } while (token);
      return out;
    },
    async remove(key) {
      await send('DELETE', key);
    },
    /** The object's bytes and type, or null when it isn't there. */
    async get(key) {
      const res = await send('GET', key).catch((e) => {
        if (/: 404 /.test(String(e.message))) return null;
        throw e;
      });
      if (!res) return null;
      return { bytes: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || 'application/octet-stream' };
    },
    /** Uploads bytes from memory. */
    async put(key, bytes, contentType = 'application/octet-stream') {
      const body = Buffer.from(bytes);
      await send('PUT', key, {
        headers: { 'content-type': contentType },
        unsigned: { 'content-length': String(body.length) },
        payloadHash: crypto.createHash('sha256').update(body).digest('hex'),
        body,
      });
      return body.length;
    },
    /** Every bucket these keys can see (path style only). */
    async buckets() {
      const res = await send('GET', '', { noBucket: true });
      return parseBuckets(await res.text());
    },
  };
}

module.exports = { signV4, parseList, parseBuckets, client, encode, EMPTY_SHA256 };
