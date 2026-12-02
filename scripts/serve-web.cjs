#!/usr/bin/env node
/**
 * Serves the exported web app (dist/) for hosting on Railway or any Node host.
 * - Unknown paths fall back to index.html (client-side routing, e.g. /join/<code>)
 *   but a missing file (a path with an extension) is a 404, not the HTML page
 * - /.well-known/assetlinks.json and apple-app-site-association (Android app
 *   links, iOS universal links), made from brand.json and ANDROID_CERT_SHA256 /
 *   APPLE_TEAM_ID; a 404 until those are set
 * - /cal/<token>.ics: a person's trips as a calendar ("Add to calendar"), from
 *   calendar_feed() with the public key; the token is the only key
 * - /s/<code>: a trip's public link ("Share trip"), a page made here with its
 *   own link-preview tags, and /s/<code>/card.jpg?format=og|square|story, its
 *   card image; both from the shared-trip function (SHARED_TRIP_URL, else
 *   <EXPO_PUBLIC_SUPABASE_URL>/functions/v1/shared-trip). Kept out of search engines.
 * - Fingerprinted assets under /_expo/static and /assets get long cache headers
 * - Security headers on every response: a Content-Security-Policy limited to
 *   this site, the Supabase API, the map tiles and the exchange-rate service;
 *   no framing; HSTS behind HTTPS. Extra hosts: CSP_CONNECT_EXTRA="https://a https://b".
 *
 *   node scripts/serve-web.cjs [dir=dist]      (listens on $PORT, default 8081)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const brand = require('../brand.json');
const { buildCalendar } = require('./ics.cjs');
const { renderSharePage, renderShareMissing } = require('./share-page.cjs');
const { clientAddress, makeLimiter } = require('./rate-limit.cjs');

function originOf(u) {
  try {
    return u ? new URL(u).origin : null;
  } catch {
    return null;
  }
}

/** Security headers for every response. `https` = the request reached us over HTTPS. */
function securityHeaders(env, https) {
  const supabase = originOf(env.EXPO_PUBLIC_SUPABASE_URL);
  const webPurchases = !!env.EXPO_PUBLIC_REVENUECAT_WEB_KEY;
  const connect = [
    "'self'",
    // Photos picked on the web are read from in-page blob:/data: addresses before upload.
    'blob:',
    'data:',
    // Without a configured API address, allow any secure host rather than break the app.
    ...(supabase ? [supabase, supabase.replace(/^http/, 'ws')] : ['https:', 'wss:']),
    'https://tiles.openfreemap.org',
    originOf(env.EXPO_PUBLIC_MAP_STYLE_URL),
    'https://api.frankfurter.dev',
    // Address and place search (src/lib/geocode.ts).
    originOf(env.EXPO_PUBLIC_GEOCODER_URL) || 'https://photon.komoot.io',
    // Crash reports (src/lib/crash-reporting.ts), when EXPO_PUBLIC_SENTRY_DSN is set.
    originOf(env.EXPO_PUBLIC_SENTRY_DSN),
    // Opt-in usage analytics (src/lib/analytics.ts), when EXPO_PUBLIC_POSTHOG_KEY is set.
    env.EXPO_PUBLIC_POSTHOG_KEY ? originOf(env.EXPO_PUBLIC_POSTHOG_HOST) || 'https://eu.i.posthog.com' : null,
    // Weather for packing suggestions (src/lib/weather.ts).
    originOf(env.EXPO_PUBLIC_WEATHER_URL) || 'https://api.met.no',
    // A famous photo of the trip's destination (src/lib/place-photo.ts); the photo itself is an image (img-src).
    'https://en.wikipedia.org',
    // Things to do at the destination (src/lib/guide.ts).
    'https://en.wikivoyage.org',
    'https://commons.wikimedia.org',
    // Local emergency numbers for the safety card (src/lib/emergency.ts).
    'https://www.wikidata.org',
    ...(webPurchases ? ['https://api.revenuecat.com', 'https://api.stripe.com'] : []),
    ...String(env.CSP_CONNECT_EXTRA || '').split(/\s+/).filter((x) => /^(https|wss):\/\/[^\s;,']+$/.test(x)),
  ].filter(Boolean);
  const csp = [
    "default-src 'self'",
    `script-src 'self'${webPurchases ? ' https://js.stripe.com' : ''}`,
    // React Native Web writes its styles at runtime.
    "style-src 'self' 'unsafe-inline'",
    // Avatars from sign-in providers, signed photo links, map sprites.
    `img-src 'self' data: blob: https:${supabase ? ` ${supabase}` : ''}`,
    "font-src 'self' data:",
    `connect-src ${[...new Set(connect)].join(' ')}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    `frame-src ${webPurchases ? 'https://js.stripe.com https://hooks.stripe.com' : "'none'"}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=(), usb=(), payment=(self), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    ...(https ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}

/**
 * Android app links: which app may open this site's /join links. ANDROID_CERT_SHA256
 * is the app signing key's SHA-256 fingerprint (Play Console → App integrity),
 * several separated by commas. Null until it's set.
 */
function assetLinks(env) {
  const prints = String(env.ANDROID_CERT_SHA256 || '')
    .split(',')
    .map((x) => x.trim().toUpperCase())
    .filter((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
  if (!prints.length) return null;
  const pkg = env.TRIPLEY_BUNDLE_ID || brand.androidPackage;
  return [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints } }];
}

/** iOS universal links for /join, once APPLE_TEAM_ID is set. */
function appleAppSiteAssociation(env) {
  const team = String(env.APPLE_TEAM_ID || '').trim();
  if (!/^[A-Z0-9]{10}$/.test(team)) return null;
  const app = `${team}.${env.TRIPLEY_BUNDLE_ID || brand.iosBundleId}`;
  return {
    applinks: { details: [{ appIDs: [app], components: [{ '/': '/join/*', comment: 'Trip invite links open the app' }] }] },
    webcredentials: { apps: [app] },
  };
}

/**
 * /cal/<64 hex>.ics, optionally ?trip=<uuid>: the token's trips as a calendar.
 * An unknown token gets an empty calendar (nothing tells it apart).
 */
async function calendarResponse(token, trip, origin, env = process.env, fetchImpl = fetch) {
  const supabase = String(env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabase || !key) return { status: 503, body: 'Calendar links aren’t set up on this server.' };
  const res = await fetchImpl(`${supabase}/rest/v1/rpc/calendar_feed`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, p_trip: trip }),
  });
  if (!res.ok) return { status: 502, body: 'The calendar isn’t available right now. Try again later.' };
  const events = await res.json();
  const list = Array.isArray(events) ? events : [];
  const tripName = trip ? list.find((e) => e && e.trip_id === trip)?.trip_name : null;
  const name = tripName ? `${tripName} (${brand.name})` : `${brand.name}: my trips`;
  return { status: 200, body: buildCalendar(list, { name, domain: brand.domain, origin }) };
}

/**
 * Request limits per visitor, counted in the database (scripts/rate-limit.cjs):
 * [requests, seconds]. Calendar apps refresh every few hours; a shared page
 * comes with its card and up to 12 photos; and an address that keeps asking for
 * links that don't exist is cut off for a while, so guessing codes goes nowhere.
 */
const LIMITS = {
  calendar: [60, 600],
  share: [120, 600],
  sharePhoto: [600, 600],
  shareMisses: [30, 3600],
};

const SHARE_CODE = /^(?:[0-9a-f]{16}|[0-9a-f]{32})$/;

/**
 * A trip's public link from the shared-trip function: { status: 200, trip },
 * { status: 404 } for an unknown or turned-off link, else 502/503.
 */
async function fetchSharedTrip(code, env = process.env, fetchImpl = fetch) {
  if (!SHARE_CODE.test(code)) return { status: 404 };
  const supabase = String(env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const url = env.SHARED_TRIP_URL || (supabase ? `${supabase}/functions/v1/shared-trip` : '');
  if (!url) return { status: 503 };
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { apikey: key } : {}) },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return { status: 404 };
    if (!res.ok) return { status: 502 };
    const body = await res.json();
    return body && body.trip && body.trip.code === code ? { status: 200, trip: { ...body.trip, photos: photoCount(body.trip.photos) } } : { status: 502 };
  } catch {
    return { status: 502 };
  }
}

/** How many photos a link has (0–12; anything else counts as none). */
function photoCount(n) {
  return Number.isInteger(n) && n > 0 ? Math.min(n, 12) : 0;
}

const SHARED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SHARED_PHOTO_BYTES = 15 * 1024 * 1024;

/**
 * Photo number `n` of a public link, from the shared-trip function, which
 * checks the link is still live each time (so a link that's turned off or
 * expired stops showing its photos at once): { status: 200, type, bytes },
 * { status: 404 }, or 502/503.
 */
async function fetchSharedPhoto(code, n, env = process.env, fetchImpl = fetch) {
  if (!SHARE_CODE.test(code) || !Number.isInteger(n) || n < 0 || n > 11) return { status: 404 };
  const supabase = String(env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const url = env.SHARED_TRIP_URL || (supabase ? `${supabase}/functions/v1/shared-trip` : '');
  if (!url) return { status: 503 };
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { apikey: key } : {}) },
      body: JSON.stringify({ code, photo: n }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { status: 404 };
    if (!res.ok) return { status: 502 };
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!SHARED_PHOTO_TYPES.includes(type)) return { status: 502 };
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_SHARED_PHOTO_BYTES) return { status: 502 };
    return { status: 200, type, bytes };
  } catch {
    return { status: 502 };
  }
}

/** The page's view of a link: its photos as this site's own /s/<code>/photo/<n> addresses. */
function pageTrip(trip, origin) {
  return { ...trip, photos: Array.from({ length: trip.photos }, (_, i) => `${origin}/s/${trip.code}/photo/${i}`) };
}

/**
 * Cards already drawn (10 minutes, made again if the link changed). The link
 * itself is asked for on every request, so one that's turned off stops at once.
 */
const cardCache = new Map();
function remember(map, key, value, max) {
  if (map.size >= max) map.delete(map.keys().next().value);
  map.set(key, { value, at: Date.now() });
}
function recall(map, key, ms) {
  const hit = map.get(key);
  return hit && Date.now() - hit.at < ms ? hit.value : undefined;
}

module.exports = {
  securityHeaders,
  robotsTxt,
  sitemapXml,
  publicOrigin,
  assetLinks,
  appleAppSiteAssociation,
  calendarResponse,
  LIMITS,
  fetchSharedTrip,
  fetchSharedPhoto,
  pageTrip,
};

const root = path.resolve(process.argv[2] || 'dist');
const port = Number(process.env.PORT || 8081);
const index = path.join(root, 'index.html');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Pages anyone can read (the rest needs an account, or is someone's trip). */
const PUBLIC_PAGES = ['/', '/why-tripley', '/privacy', '/terms', '/account-deletion', '/sign-up', '/sign-in'];

/** This site's address: the configured domain, else the host the request came to. */
function publicOrigin(req) {
  const domain = (process.env.EXPO_PUBLIC_APP_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const host = /^[A-Za-z0-9.-]+(:\d+)?$/.test(domain) && domain ? domain : String(req.headers.host || 'localhost').replace(/[^A-Za-z0-9.:-]/g, '');
  const proto = req.headers['x-forwarded-proto'] === 'https' || !/^(localhost|127\.)/.test(host) ? 'https' : 'http';
  return `${proto}://${host}`;
}

function robotsTxt(origin) {
  return ['User-agent: *', 'Allow: /', 'Disallow: /trip/', 'Disallow: /join/', 'Disallow: /profile', 'Disallow: /notifications', 'Disallow: /cal/', 'Disallow: /s/', `Sitemap: ${origin}/sitemap.xml`, ''].join('\n');
}

function sitemapXml(origin) {
  const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${origin}${p === '/' ? '/' : p}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function serve() {
if (!fs.existsSync(index)) {
  console.error(`No ${index}. Run "npx expo export --platform web" first.`);
  process.exit(1);
}

const allow = makeLimiter();

/** A trip's public link: its page, its card image, or one of its photos. */
async function serveShared(req, res, [, code, isCard, photoNumber], security) {
  const noindex = { 'X-Robots-Tag': 'noindex, nofollow' };
  const ip = clientAddress(req);
  const tooMany = () => res.writeHead(429, { ...security, ...noindex, 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '600' }).end('Too many requests. Try again later.');
  // An address that keeps asking for links that don't exist is cut off for a while.
  if (!(await allow('share-miss', ip, ...LIMITS.shareMisses, false))) return tooMany();
  const missed = () => allow('share-miss', ip, ...LIMITS.shareMisses).catch(() => undefined);

  if (photoNumber !== undefined) {
    if (!(await allow('share-photo', ip, ...LIMITS.sharePhoto))) return tooMany();
    // One chosen photo, checked against the link on every request; never cached.
    const photo = await fetchSharedPhoto(code, Number(photoNumber));
    if (photo.status !== 200) {
      if (photo.status === 404) await missed();
      res.writeHead(photo.status === 404 ? 404 : 502, { ...security, ...noindex, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('Not found');
      return;
    }
    res
      .writeHead(200, { ...security, ...noindex, 'Content-Type': photo.type, 'Cache-Control': 'no-store', 'Content-Length': String(photo.bytes.length) })
      .end(req.method === 'HEAD' ? undefined : photo.bytes);
    return;
  }

  if (!(await allow('share', ip, ...LIMITS.share))) return tooMany();
  const params = new URL(req.url || '/', 'http://x').searchParams;
  const format = ['og', 'square', 'story'].includes(params.get('format')) ? params.get('format') : 'og';
  const answer = await fetchSharedTrip(code);
  if (answer.status !== 200) {
    const status = answer.status === 404 ? 404 : 502;
    if (status === 404) await missed();
    if (isCard) {
      res.writeHead(status, { ...security, ...noindex, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(status === 404 ? 'Not found' : 'Not available right now');
      return;
    }
    res
      .writeHead(status, { ...security, ...noindex, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      .end(req.method === 'HEAD' ? undefined : renderShareMissing());
    return;
  }
  const trip = answer.trip;
  if (!isCard) {
    const origin = publicOrigin(req);
    res
      .writeHead(200, { ...security, ...noindex, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      .end(req.method === 'HEAD' ? undefined : renderSharePage(pageTrip(trip, origin), origin));
    return;
  }
  // The same link with the same content keeps its card for 10 minutes.
  const version = JSON.stringify([trip.name, trip.destination, trip.theme, trip.starts_on, trip.ends_on, trip.days, trip.stops, trip.place_photo && trip.place_photo.url, trip.photos]);
  const key = `${code}:${format}`;
  let card = recall(cardCache, key, 10 * 60_000);
  if (!card || card.version !== version) {
    const { renderCard } = require('./share-card.cjs');
    card = { version, bytes: await renderCard(trip, format, { loadPhoto: (n) => fetchSharedPhoto(code, n) }) };
    remember(cardCache, key, card, 200);
  }
  const download = params.get('download') === '1';
  res
    .writeHead(200, {
      ...security,
      ...noindex,
      'Content-Type': 'image/jpeg',
      // Asked again each time, so a card stops with its link.
      'Cache-Control': 'no-cache',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${brand.slug}-trip-${format}.jpg"`,
    })
    .end(req.method === 'HEAD' ? undefined : card.bytes);
}

const server = http.createServer((req, res) => {
    const https = req.headers['x-forwarded-proto'] === 'https';
    const security = securityHeaders(process.env, https);
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    } catch {
      res.writeHead(400, security).end('Bad request');
      return;
    }
    // Search engines: the public pages, and keep private trip pages out.
    if (urlPath === '/robots.txt' || urlPath === '/sitemap.xml') {
      const origin = publicOrigin(req);
      const body = urlPath === '/robots.txt' ? robotsTxt(origin) : sitemapXml(origin);
      res
        .writeHead(200, { ...security, 'Content-Type': urlPath === '/robots.txt' ? 'text/plain; charset=utf-8' : 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
        .end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    const cal = /^\/cal\/([0-9a-f]{64})\.ics$/.exec(urlPath);
    if (cal) {
      const tripParam = new URL(req.url || '/', 'http://x').searchParams.get('trip');
      const trip = tripParam && /^[0-9a-f-]{36}$/i.test(tripParam) ? tripParam.toLowerCase() : null;
      allow('cal', clientAddress(req), ...LIMITS.calendar)
        .then((ok) => (ok ? calendarResponse(cal[1], trip, publicOrigin(req)) : { status: 429, body: 'Too many requests. Try again later.', retry: true }))
        .then(({ status, body, retry }) => {
          if (retry) {
            res.writeHead(429, { ...security, 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '600' }).end(body);
            return;
          }
          const type = status === 200 ? 'text/calendar; charset=utf-8' : 'text/plain; charset=utf-8';
          res
            .writeHead(status, { ...security, 'Content-Type': type, 'Cache-Control': 'private, max-age=900', 'X-Robots-Tag': 'noindex', 'Content-Disposition': `inline; filename="${brand.slug}.ics"` })
            .end(req.method === 'HEAD' ? undefined : body);
        })
        .catch(() => {
          res.writeHead(502, { ...security, 'Content-Type': 'text/plain; charset=utf-8' }).end('The calendar isn’t available right now.');
        });
      return;
    }
    // A trip's public link: its page, or its card image.
    const shared = /^\/s\/([0-9a-f]{32}|[0-9a-f]{16})(?:(\/card\.jpg)|\/photo\/(\d{1,2}))?\/?$/.exec(urlPath);
    if (!shared && (urlPath === '/s' || urlPath.startsWith('/s/'))) {
      res
        .writeHead(404, { ...security, 'X-Robots-Tag': 'noindex, nofollow', 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(req.method === 'HEAD' ? undefined : renderShareMissing());
      return;
    }
    if (shared) {
      serveShared(req, res, shared, security).catch(() => {
        if (!res.headersSent) res.writeHead(502, { ...security, 'X-Robots-Tag': 'noindex, nofollow', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not available right now.');
      });
      return;
    }
    if (urlPath === '/.well-known/assetlinks.json' || urlPath === '/.well-known/apple-app-site-association') {
      const body = urlPath.endsWith('.json') ? assetLinks(process.env) : appleAppSiteAssociation(process.env);
      if (!body) {
        res.writeHead(404, { ...security, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Not found');
        return;
      }
      res
        .writeHead(200, { ...security, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' })
        .end(req.method === 'HEAD' ? undefined : JSON.stringify(body, null, 2));
      return;
    }
    let file = path.join(root, path.normalize(urlPath));
    if (!file.startsWith(root)) {
      res.writeHead(403, security).end('Forbidden');
      return;
    }
    let isFile = false;
    try {
      isFile = fs.statSync(file).isFile();
    } catch {
      isFile = false;
    }
    if (!isFile) {
      // Routes have no extension; a missing script or image must not get HTML
      // back (a browser would run or cache it as the wrong type).
      if (path.extname(urlPath)) {
        res.writeHead(404, { ...security, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }).end('Not found');
        return;
      }
      file = index;
    }

    const headers = {
      ...security,
      'Content-Type': urlPath.startsWith('/.well-known/') ? 'application/json' : TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control':
        file !== index && (urlPath.startsWith('/_expo/static/') || urlPath.startsWith('/assets/'))
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
});

// Listen on IPv6 + IPv4 where available (Railway), else IPv4 only.
server.once('listening', () => console.log(`${brand.name} web serving ${root} on port ${port}`));
server.once('error', (err) => {
  if (err.code !== 'EAFNOSUPPORT') throw err;
  server.listen(port, '0.0.0.0');
});
server.listen(port, '::');
}

if (require.main === module) serve();
