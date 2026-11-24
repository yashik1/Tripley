/** Security headers sent by the web server (scripts/serve-web.cjs). */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { securityHeaders } = createRequire(import.meta.url)('../../scripts/serve-web.cjs') as {
  securityHeaders: (env: Record<string, string | undefined>, https: boolean) => Record<string, string>;
};

const env = { EXPO_PUBLIC_SUPABASE_URL: 'https://api.tripley.test/' };
const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

describe('web security headers', () => {
  it('limits scripts and connections to this site, the API, the map, exchange rates, address search and weather', () => {
    const csp = securityHeaders(env, true)['Content-Security-Policy'];
    expect(directive(csp, 'script-src')).toBe("script-src 'self'");
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' blob: data: https://api.tripley.test wss://api.tripley.test https://tiles.openfreemap.org https://api.frankfurter.dev https://photon.komoot.io https://api.met.no https://en.wikipedia.org https://en.wikivoyage.org https://commons.wikimedia.org https://www.wikidata.org",
    );
    expect(directive(csp, 'img-src')).toBe("img-src 'self' data: blob: https: https://api.tripley.test");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(directive(csp, 'script-src')).not.toContain('unsafe-inline');
  });

  it('HSTS and HTTPS upgrades only behind HTTPS (so local http testing works)', () => {
    expect(securityHeaders(env, true)['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(securityHeaders(env, false)['Strict-Transport-Security']).toBeUndefined();
    expect(securityHeaders(env, false)['Content-Security-Policy']).not.toContain('upgrade-insecure-requests');
  });

  it('no framing, no sniffing, limited device features', () => {
    const h = securityHeaders(env, true);
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Permissions-Policy']).toContain('microphone=()');
  });

  it('extra hosts must be plain https/wss origins (no directive injection)', () => {
    const csp = securityHeaders({ ...env, CSP_CONNECT_EXTRA: "https://ok.example wss://ws.example https://evil; script-src * javascript:x" }, true)[
      'Content-Security-Policy'
    ];
    expect(directive(csp, 'connect-src')).toContain('https://ok.example wss://ws.example');
    expect(csp).not.toContain('script-src *');
    expect(csp).not.toContain('evil;');
  });

  it('a self-hosted address search server replaces the public one', () => {
    const csp = securityHeaders({ ...env, EXPO_PUBLIC_GEOCODER_URL: 'https://geo.tripley.test/' }, true)['Content-Security-Policy'];
    expect(directive(csp, 'connect-src')).toContain('https://geo.tripley.test');
    expect(directive(csp, 'connect-src')).not.toContain('photon.komoot.io');
  });

  it('web purchases add only the payment provider’s hosts', () => {
    const csp = securityHeaders({ ...env, EXPO_PUBLIC_REVENUECAT_WEB_KEY: 'rcb_x' }, true)['Content-Security-Policy'];
    expect(directive(csp, 'script-src')).toBe("script-src 'self' https://js.stripe.com");
    expect(directive(csp, 'connect-src')).toContain('https://api.revenuecat.com');
  });
});

describe('search engines', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { robotsTxt, sitemapXml, publicOrigin } = require('../../scripts/serve-web.cjs');

  it('robots.txt keeps private trip pages out and points to the sitemap', () => {
    const r = robotsTxt('https://tripley.app');
    expect(r).toContain('Disallow: /trip/');
    expect(r).toContain('Disallow: /join/');
    expect(r).toContain('Sitemap: https://tripley.app/sitemap.xml');
  });

  it('the sitemap lists only public pages', () => {
    const x = sitemapXml('https://tripley.app');
    expect(x).toContain('<loc>https://tripley.app/why-tripley</loc>');
    expect(x).toContain('<loc>https://tripley.app/privacy</loc>');
    expect(x).not.toContain('/trip/');
  });

  it('uses the configured domain, else the request’s host (cleaned)', () => {
    const prev = process.env.EXPO_PUBLIC_APP_DOMAIN;
    process.env.EXPO_PUBLIC_APP_DOMAIN = 'tripley.app';
    expect(publicOrigin({ headers: { host: 'evil.example' } })).toBe('https://tripley.app');
    delete process.env.EXPO_PUBLIC_APP_DOMAIN;
    expect(publicOrigin({ headers: { host: 'localhost:8081' } })).toBe('http://localhost:8081');
    expect(publicOrigin({ headers: { host: 'web.up.railway.app"><script>' } })).toBe('https://web.up.railway.appscript');
    if (prev !== undefined) process.env.EXPO_PUBLIC_APP_DOMAIN = prev;
  });
});

describe('app links (/.well-known)', () => {
  const { assetLinks, appleAppSiteAssociation } = createRequire(import.meta.url)('../../scripts/serve-web.cjs') as {
    assetLinks: (env: Record<string, string | undefined>) => unknown;
    appleAppSiteAssociation: (env: Record<string, string | undefined>) => unknown;
  };
  const brand = createRequire(import.meta.url)('../../brand.json') as { androidPackage: string; iosBundleId: string };
  const print = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).toUpperCase().padStart(2, '0').slice(-2)).join(':');

  it('nothing until the signing fingerprint or team id is set', () => {
    expect(assetLinks({})).toBeNull();
    expect(assetLinks({ ANDROID_CERT_SHA256: 'YOUR_ANDROID_SIGNING_CERT_SHA256' })).toBeNull();
    expect(appleAppSiteAssociation({})).toBeNull();
    expect(appleAppSiteAssociation({ APPLE_TEAM_ID: 'YOUR_TEAM' })).toBeNull();
  });

  it('the app ids come from brand.json; several fingerprints allowed', () => {
    expect(assetLinks({ ANDROID_CERT_SHA256: `${print.toLowerCase()}, ${print}` })).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: brand.androidPackage, sha256_cert_fingerprints: [print, print] },
      },
    ]);
    expect(appleAppSiteAssociation({ APPLE_TEAM_ID: 'ABCDE12345' })).toMatchObject({
      applinks: { details: [{ appIDs: [`ABCDE12345.${brand.iosBundleId}`] }] },
      webcredentials: { apps: [`ABCDE12345.${brand.iosBundleId}`] },
    });
  });
});

describe('calendar links (/cal/<token>.ics)', () => {
  const { calendarResponse, calendarAllowed, robotsTxt } = createRequire(import.meta.url)('../../scripts/serve-web.cjs') as {
    calendarResponse: (token: string, trip: string | null, origin: string, env: Record<string, string | undefined>, fetchImpl: typeof fetch) => Promise<{ status: number; body: string }>;
    calendarAllowed: (ip: string, now?: number, limit?: number) => boolean;
    robotsTxt: (origin: string) => string;
  };
  const token = 'a'.repeat(64);
  const env = { EXPO_PUBLIC_SUPABASE_URL: 'https://api.tripley.test/', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-key' };
  const trip = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';

  it('asks calendar_feed with the public key and answers a calendar named after the trip', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify([{ kind: 'stop', id: 's1', trip_id: trip, trip_name: 'Lisbon', title: 'Oceanário', start_day: '2026-12-02', start_time: '10:00', end_day: '2026-12-02', end_time: null }]), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await calendarResponse(token, trip, 'https://tripley.app', env, fetchImpl);
    expect(calls[0].url).toBe('https://api.tripley.test/rest/v1/rpc/calendar_feed');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_token: token, p_trip: trip });
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('public-anon-key');
    expect(r.status).toBe(200);
    expect(r.body).toContain('X-WR-CALNAME:Lisbon (Tripley)');
    expect(r.body).toContain('SUMMARY:Oceanário');
  });

  it('an unknown link gets an empty calendar; errors and missing setup say so', async () => {
    const empty = (async () => new Response('[]', { status: 200 })) as unknown as typeof fetch;
    const r = await calendarResponse(token, null, 'https://tripley.app', env, empty);
    expect(r.status).toBe(200);
    expect(r.body).toContain('X-WR-CALNAME:Tripley: my trips');
    expect(r.body).not.toContain('BEGIN:VEVENT');
    const down = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    expect((await calendarResponse(token, null, 'https://tripley.app', env, down)).status).toBe(502);
    expect((await calendarResponse(token, null, 'https://tripley.app', {}, down)).status).toBe(503);
  });

  it('a limit per address, and search engines stay out', () => {
    const now = 1_000_000;
    for (let i = 0; i < 3; i += 1) expect(calendarAllowed('203.0.113.9', now, 3)).toBe(true);
    expect(calendarAllowed('203.0.113.9', now, 3)).toBe(false);
    expect(calendarAllowed('203.0.113.9', now + 11 * 60_000, 3)).toBe(true);
    expect(robotsTxt('https://tripley.app')).toContain('Disallow: /cal/');
  });
});
