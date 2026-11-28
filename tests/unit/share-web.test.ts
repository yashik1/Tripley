/** A trip's public link on the website: the page, the card image and the server's helpers. */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const req = createRequire(import.meta.url);
const { renderSharePage, renderShareMissing } = req('../../scripts/share-page.cjs');
const { cardSvg, renderCard, wrapText, dateRange, summaryLine, fetchImage, FORMATS } = req('../../scripts/share-card.cjs');
const { fetchSharedTrip, robotsTxt, shareAllowed, cardPhotoOrigins } = req('../../scripts/serve-web.cjs');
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
  photos: [] as string[],
  shared_at: '2026-11-28T10:00:00Z',
};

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

  it('the chosen photos, only from http(s) addresses; the first one leads (then no destination credit)', () => {
    const withPhotos = renderSharePage({ ...TRIP, photos: ['https://api.example.com/sign/a.jpg?token=1', 'javascript:alert(1)'] }, 'https://tripley.app');
    expect(withPhotos).toContain('<img src="https://api.example.com/sign/a.jpg?token=1" alt="">');
    expect(withPhotos).not.toContain('javascript:');
    expect(withPhotos).not.toContain('Wikimedia Commons</a>');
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

  it('keeps public links out of search engines, limits requests, and fetches card photos only from its own API', () => {
    expect(robotsTxt('https://tripley.app')).toContain('Disallow: /s/');
    const now = 1_000_000;
    for (let i = 0; i < 120; i += 1) expect(shareAllowed('9.9.9.9', now)).toBe(true);
    expect(shareAllowed('9.9.9.9', now)).toBe(false);
    expect(shareAllowed('9.9.9.9', now + 11 * 60_000)).toBe(true);
    expect(cardPhotoOrigins(env)).toEqual(['https://api.tripley.test']);
  });
});
