/** A trip's public link on the website: the page, the card image and the server's helpers. */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const req = createRequire(import.meta.url);
const { renderSharePage, renderShareMissing } = req('../../scripts/share-page.cjs');
const { cardSvg, renderCard, wrapText, dateRange, summaryLine, fetchImage, FORMATS } = req('../../scripts/share-card.cjs');
const { fetchSharedTrip, fetchSharedPhoto, pageTrip, robotsTxt, LIMITS } = req('../../scripts/serve-web.cjs');
const { clientAddress, bucketFor, memoryCounter, makeLimiter } = req('../../scripts/rate-limit.cjs');
const jpeg = req('jpeg-js');

const CODE = '0123456789abcdef';
const TRIP = {
  code: CODE,
  name: 'Lisbon <script>alert(1)</script> & co',
  destination: 'Lisbon, Portugal',
  theme: 'city',
  place_photo: { url: 'https://upload.wikimedia.org/a/Lisbon.jpg', page: 'https://commons.wikimedia.org/wiki/File:Lisbon.jpg', credit: 'Photo: Jo "J" (CC BY-SA 4.0)' },
  starts_on: '2026-12-10',
  ends_on: '2026-12-14',
  days: 5,
  stops: 3,
  plan: [
    { day: 1, date: '2026-12-10', stops: ['Sunset at <Miradouro>'] },
    { day: 2, date: null, stops: [] },
  ],
  photos: 0,
  shared_at: '2026-11-28T10:00:00Z',
};
const CODE32 = '0123456789abcdef0123456789abcdef';

describe('the public page', () => {
  const html = renderSharePage(TRIP, 'https://tripley.app');

  it('link-preview tags with the trip’s own title and card image', () => {
    expect(html).toContain('<meta property="og:title" content="Lisbon &lt;script&gt;alert(1)&lt;/script&gt; &amp; co · Lisbon, Portugal">');
    expect(html).toContain(`<meta property="og:image" content="https://tripley.app/s/${CODE}/card.jpg?format=og">`);
    expect(html).toContain(`<meta property="og:url" content="https://tripley.app/s/${CODE}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain('10–14 Dec 2026 · 3 stops');
  });

  it('escapes everything and runs no scripts', () => {
    expect(html).not.toContain('<script');
    expect(html).toContain('Sunset at &lt;Miradouro&gt;');
    expect(html).toContain('Photo: Jo &quot;J&quot; (CC BY-SA 4.0)');
  });

  it('days with no stops are left out; the destination photo is credited with a link', () => {
    expect(html).toContain('Day 1 · 10 Dec 2026');
    expect(html).not.toContain('Day 2');
    expect(html).toContain('<a href="https://commons.wikimedia.org/wiki/File:Lisbon.jpg" rel="noopener">Wikimedia Commons</a>');
  });

  it('the chosen photos come from this site, by number, never as storage links; the first one leads', () => {
    const page = pageTrip({ ...TRIP, code: CODE32, photos: 2 }, 'https://tripley.app');
    expect(page.photos).toEqual([`https://tripley.app/s/${CODE32}/photo/0`, `https://tripley.app/s/${CODE32}/photo/1`]);
    const withPhotos = renderSharePage(page, 'https://tripley.app');
    expect(withPhotos).toContain(`<img src="https://tripley.app/s/${CODE32}/photo/0" alt="">`);
    expect(withPhotos).toContain(`<img src="https://tripley.app/s/${CODE32}/photo/1" alt="" loading="lazy">`);
    expect(withPhotos).not.toContain('storage/v1');
    expect(withPhotos).not.toContain('Wikimedia Commons</a>');
    // Only http(s) addresses ever reach the page.
    expect(renderSharePage({ ...TRIP, photos: ['javascript:alert(1)'] }, 'https://tripley.app')).not.toContain('javascript:');
  });

  it('a page for a link that was turned off', () => {
    expect(renderShareMissing()).toContain('This link isn’t available');
  });
});

describe('the card', () => {
  it('each size has its dimensions; text is escaped', () => {
    for (const [format, { width, height }] of Object.entries(FORMATS) as [string, { width: number; height: number }][]) {
      const svg = cardSvg(TRIP, format);
      expect(svg).toContain(`width="${width}" height="${height}"`);
      expect(svg).not.toContain('<script>');
      expect(svg).toContain('&lt;script&gt;');
    }
  });

  it('wraps long names and cuts them with “…”', () => {
    expect(wrapText('A very long trip name for the whole family reunion', 300, 40, 2)).toHaveLength(2);
    expect(wrapText('A very long trip name for the whole family reunion', 300, 40, 2)[1].endsWith('…')).toBe(true);
    expect(wrapText('Short', 300, 40, 2)).toEqual(['Short']);
  });

  it('dates, or else days and stops', () => {
    expect(dateRange('2026-12-10', '2026-12-14')).toBe('10–14 Dec 2026');
    expect(dateRange('2026-12-28', '2027-01-03')).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(dateRange('2026-11-28', '2026-12-02')).toBe('28 Nov – 2 Dec 2026');
    expect(dateRange(null, null)).toBeNull();
    expect(summaryLine({ ...TRIP, starts_on: null, ends_on: null })).toBe('5 days · 3 stops');
    expect(summaryLine({ ...TRIP, starts_on: null, ends_on: null, days: 1, stops: 1 })).toBe('1 day · 1 stop');
  });

  it('the card reads the link’s own photos through the link (JPEG or PNG), else does without', async () => {
    const tiny = Buffer.from(jpeg.encode({ data: Buffer.alloc(2 * 2 * 4, 200), width: 2, height: 2 }, 80).data);
    const asked: number[] = [];
    const bytes = await renderCard({ ...TRIP, place_photo: null, photos: 2 }, 'og', {
      loadPhoto: async (n: number) => {
        asked.push(n);
        return n === 0 ? { status: 200, type: 'image/webp', bytes: Buffer.from([1]) } : { status: 200, type: 'image/jpeg', bytes: tiny };
      },
    });
    expect(asked).toEqual([0, 1]);
    expect(jpeg.decode(bytes, { useTArray: true }).width).toBe(1200);
    const gone = await renderCard({ ...TRIP, place_photo: null, photos: 1 }, 'og', { loadPhoto: async () => ({ status: 404 }) });
    expect(jpeg.decode(gone, { useTArray: true }).width).toBe(1200);
  });

  it('a JPEG of the right size, without a photo when none can be fetched', async () => {
    const bytes = await renderCard({ ...TRIP, place_photo: null }, 'square');
    const img = jpeg.decode(bytes, { useTArray: true });
    expect([img.width, img.height]).toEqual([1080, 1080]);
  });

  it('photos only from allowed addresses, JPEG or PNG, not too big', async () => {
    const calls: string[] = [];
    const ok = async (url: string) => {
      calls.push(url);
      return { ok: true, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    };
    expect(await fetchImage('https://evil.example/a.jpg', ['https://api.example.com'], ok)).toBeNull();
    expect(await fetchImage('http://169.254.169.254/latest', ['https://api.example.com'], ok)).toBeNull();
    expect(calls).toEqual([]);
    expect((await fetchImage('https://api.example.com/sign/a.jpg', ['https://api.example.com'], ok))?.href).toBe('data:image/jpeg;base64,AQID');
    const webp = async () => ({ ok: true, headers: new Map([['content-type', 'image/webp']]), arrayBuffer: async () => new ArrayBuffer(3) });
    expect(await fetchImage('https://api.example.com/a.webp', ['https://api.example.com'], webp)).toBeNull();
    const huge = async () => ({ ok: true, headers: new Map([['content-type', 'image/png']]), arrayBuffer: async () => new ArrayBuffer(9 * 1024 * 1024) });
    expect(await fetchImage('https://api.example.com/big.png', ['https://api.example.com'], huge)).toBeNull();
  });
});

describe('the web server', () => {
  const env = { EXPO_PUBLIC_SUPABASE_URL: 'https://api.tripley.test/', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon' };

  it('asks the shared-trip function with the public key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const answer = await fetchSharedTrip(CODE, env, async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ trip: TRIP }) };
    });
    expect(answer).toEqual({ status: 200, trip: TRIP });
    expect(calls[0].url).toBe('https://api.tripley.test/functions/v1/shared-trip');
    expect(calls[0].init.body).toBe(JSON.stringify({ code: CODE }));
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('anon');
  });

  it('404 for an unknown link; a bad code never leaves the server; anything else is a 502', async () => {
    let asked = 0;
    const notFound = async () => {
      asked += 1;
      return { ok: false, status: 404, json: async () => ({}) };
    };
    expect(await fetchSharedTrip('not-a-code', env, notFound)).toEqual({ status: 404 });
    expect(asked).toBe(0);
    expect(await fetchSharedTrip(CODE, env, notFound)).toEqual({ status: 404 });
    expect(await fetchSharedTrip(CODE, env, async () => ({ ok: false, status: 500, json: async () => ({}) }))).toEqual({ status: 502 });
    expect(await fetchSharedTrip(CODE, env, async () => ({ ok: true, status: 200, json: async () => ({ trip: { ...TRIP, code: 'ffffffffffffffff' } }) }))).toEqual({ status: 502 });
    expect(await fetchSharedTrip(CODE, env, async () => Promise.reject(new Error('down')))).toEqual({ status: 502 });
    expect(await fetchSharedTrip(CODE, { ...env, SHARED_TRIP_URL: 'http://localhost:8000' }, async (url: string) => ({ ok: true, status: 200, json: async () => ({ trip: { ...TRIP, url } }) }))).toMatchObject({ status: 200 });
  });

  it('keeps public links out of search engines; limits per visitor', () => {
    expect(robotsTxt('https://tripley.app')).toContain('Disallow: /s/');
    expect(LIMITS).toEqual({ calendar: [60, 600], share: [120, 600], sharePhoto: [600, 600], shareMisses: [30, 3600] });
  });

  it('a photo is asked for by number and checked by the function each time', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const photo = (status: number, type = 'image/jpeg', size = 3) => async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: status === 200, status, headers: new Map([['content-type', type]]), arrayBuffer: async () => new ArrayBuffer(size) };
    };
    expect(await fetchSharedPhoto(CODE32, 1, env, photo(200))).toMatchObject({ status: 200, type: 'image/jpeg' });
    expect(calls[0]).toEqual({ url: 'https://api.tripley.test/functions/v1/shared-trip', body: { code: CODE32, photo: 1 } });
    expect(await fetchSharedPhoto(CODE32, 0, env, photo(404))).toEqual({ status: 404 });
    // Nothing but images, nothing huge, nothing outside the 12 photos or with a bad code.
    expect(await fetchSharedPhoto(CODE32, 0, env, photo(200, 'text/html'))).toEqual({ status: 502 });
    expect(await fetchSharedPhoto(CODE32, 0, env, photo(200, 'image/png', 16 * 1024 * 1024))).toEqual({ status: 502 });
    const before = calls.length;
    expect(await fetchSharedPhoto(CODE32, 12, env, photo(200))).toEqual({ status: 404 });
    expect(await fetchSharedPhoto('../../etc', 0, env, photo(200))).toEqual({ status: 404 });
    expect(calls.length).toBe(before);
  });

  it('the trip answer carries a photo count, not links', async () => {
    const answer = await fetchSharedTrip(CODE, env, async () => ({ ok: true, status: 200, json: async () => ({ trip: { ...TRIP, photos: 3 } }) }));
    expect(answer.trip.photos).toBe(3);
    const odd = await fetchSharedTrip(CODE, env, async () => ({ ok: true, status: 200, json: async () => ({ trip: { ...TRIP, photos: ['https://x/a.jpg'] } }) }));
    expect(odd.trip.photos).toBe(0);
  });
});

describe('request limits', () => {
  const req = (headers: Record<string, string>, remoteAddress = '10.0.0.5') => ({ headers, socket: { remoteAddress } });

  it('behind Railway’s edge, the address it saw; anywhere else, forwarding headers are ignored', () => {
    const railway = { RAILWAY_ENVIRONMENT: 'production' };
    expect(clientAddress(req({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }), railway)).toBe('203.0.113.7');
    expect(clientAddress(req({ 'x-forwarded-for': '198.51.100.1, 10.1.1.1' }), railway)).toBe('198.51.100.1');
    expect(clientAddress(req({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }), {})).toBe('10.0.0.5');
    expect(clientAddress(req({ 'x-real-ip': '203.0.113.7' }), { RAILWAY_ENVIRONMENT: 'production', TRUST_PROXY: '0' })).toBe('10.0.0.5');
    expect(clientAddress(req({ 'x-envoy-external-address': '1.1.1.1' }), railway)).toBe('10.0.0.5');
  });

  it('buckets hold a hash, never the address', () => {
    const b = bucketFor('share', '203.0.113.7');
    expect(b).toMatch(/^share:[0-9a-f]{32}$/);
    expect(b).not.toContain('203.0.113.7');
    expect(bucketFor('share', '203.0.113.8')).not.toBe(b);
  });

  it('counts in the database, with the visitor’s hashed bucket', async () => {
    const asked: unknown[][] = [];
    const allow = makeLimiter({ env: {}, query: async (_sql: string, params: unknown[]) => (asked.push(params), { rows: [{ ok: asked.length <= 2 }] }) });
    expect(await allow('share', '203.0.113.7', 2, 600)).toBe(true);
    expect(await allow('share', '203.0.113.7', 2, 600)).toBe(true);
    expect(await allow('share', '203.0.113.7', 2, 600)).toBe(false);
    expect(asked[0]).toEqual([bucketFor('share', '203.0.113.7'), 2, 600, true]);
  });

  it('if the database is out of reach, still limits (in memory), and says so once', async () => {
    const logged: unknown[] = [];
    const allow = makeLimiter({ env: {}, query: async () => Promise.reject(new Error('down')), log: (e: unknown) => logged.push(e) });
    expect(await allow('share', 'x', 2, 600)).toBe(true);
    expect(await allow('share', 'x', 2, 600)).toBe(true);
    expect(await allow('share', 'x', 2, 600)).toBe(false);
    expect(logged).toHaveLength(1);
  });

  it('the in-memory count: a window, then a fresh one; checking without counting', () => {
    const count = memoryCounter();
    expect(count('b', 1, 600, true, 1000)).toBe(true);
    expect(count('b', 1, 600, false, 1000)).toBe(false);
    expect(count('b', 1, 600, true, 1000)).toBe(false);
    expect(count('b', 1, 600, true, 1000 + 601_000)).toBe(true);
  });
});
