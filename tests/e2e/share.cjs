/**
 * "Share this trip", end to end: Ana makes a public link with the plan and a
 * photo of hers; signed out, the page shows the trip, the sight and her
 * photo but not the hotel, the flight or anyone's name; the card image comes
 * in each size. Ben makes his own link, and Ana, as organizer, turns it off.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, the shared-trip function running (SHARED_TRIP_URL for the web
 * server), DATABASE_URL, and SUPABASE_URL with SERVICE_ROLE_KEY (to put a
 * photo in storage as the app would). Photos are served by the site by number
 * and stop the moment a link is turned off; older 16-character links last 30
 * days; repeated misses from one address are refused.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SUPABASE_URL=http://127.0.0.1:54321 SERVICE_ROLE_KEY=... node tests/e2e/share.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const jpeg = require('jpeg-js');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'share-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);

const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
// A small real JPEG (sky over sea), so the card has a photo to draw.
function photo() {
  const w = 64;
  const h = 48;
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = y < h / 2 ? 140 : 20;
      data[i + 1] = y < h / 2 ? 190 : 100;
      data[i + 2] = y < h / 2 ? 240 : 160;
      data[i + 3] = 255;
    }
  return jpeg.encode({ data, width: w, height: h }, 90).data;
}

const errors = [];
async function person(browser, name, email) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  // The share buttons open Instagram and Facebook: answered here, so the test never reaches them.
  for (const host of ['https://www.instagram.com/**', 'https://www.facebook.com/**']) {
    await ctx.route(host, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stand-in</title>' }));
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/sign-up`);
  await page.getByTestId('signup-name').fill(name);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill('share-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
  return page;
}
const codeFrom = async (page) => /\/s\/([0-9a-f]{32})$/.exec((await page.getByTestId('share-url').innerText()).trim())[1];

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  if (!process.env.SUPABASE_URL || !process.env.SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SERVICE_ROLE_KEY (supabase status).');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana’s Lisbon trip: a sight, the hotel, the flight and a photo of hers');
    const ana = await person(browser, 'Ana Costa', `ana.share.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon long weekend');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    await db.query(`update public.trips set destination = 'Lisbon, Portugal', starts_on = '2026-08-01', ends_on = '2026-08-04' where id = $1`, [tripId]);
    for (const [day, title, kind] of [
      ['2026-08-01', 'Flight TP1350 to Lisbon', 'transport'],
      ['2026-08-01', 'Check in at Hotel Avenida', 'stay'],
      ['2026-08-01', 'Sunset at Miradouro', 'activity'],
      ['2026-08-02', 'Pastéis de Belém', 'food'],
    ]) {
      await db.query('insert into public.itinerary_items (trip_id, day, title, kind, created_by) values ($1, $2, $3, $4, $5)', [tripId, day, title, kind, anaId]);
    }
    const file = `share-${stamp}.jpg`;
    const path = `${tripId}/${file}`;
    const up = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/trip-photos/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`, apikey: process.env.SERVICE_ROLE_KEY, 'Content-Type': 'image/jpeg' },
      body: photo(),
    });
    if (!up.ok) throw new Error(`Upload failed (${up.status})`);
    const post = (await db.query(`insert into public.trip_posts (trip_id, author_id, kind, body) values ($1, $2, 'photos', 'View') returning id`, [tripId, anaId])).rows[0].id;
    await db.query('insert into public.post_photos (post_id, trip_id, path, position) values ($1, $2, $3, 0)', [post, tripId, path]);
    ok('ready');

    console.log('2. Share this trip: the plan and her photo');
    await ana.goto(`${BASE}/trip/${tripId}/overview`);
    await ana.getByTestId('overview-share').click();
    await ana.getByTestId('share-options').waitFor({ timeout: 15000 });
    await ana.getByTestId('share-plan').click();
    await ana.getByTestId(`share-photo-${file}`).click();
    await ana.getByTestId('share-create').click();
    await ana.getByTestId('share-ready').waitFor({ timeout: 15000 });
    const anaCode = await codeFrom(ana);
    expect(/^[0-9a-f]{32}$/.test(anaCode), `a 128-bit link was made (/s/${anaCode})`);
    const row = (await db.query('select show_plan, show_dates, photo_paths from public.trip_shares where code = $1', [anaCode])).rows[0];
    expect(row.show_plan === true && row.show_dates === true && row.photo_paths.length === 1, 'with the plan, the dates (the trip is over) and one photo');
    await ana.getByTestId('share-card-preview').waitFor({ timeout: 15000 });
    await ana.screenshot({ path: `${SHOTS}/01-share-ready.png` });

    console.log('2b. Instagram first; everything else under “Share image” and “Share link”');
    const shareLinkUrl = (await ana.getByTestId('share-url').innerText()).trim();
    const [igPicture, igTab] = await Promise.all([
      ana.waitForEvent('download', { timeout: 30000 }),
      ana.context().waitForEvent('page', { timeout: 30000 }),
      ana.getByTestId('share-instagram').click(),
    ]);
    expect(igPicture.suggestedFilename() === 'tripley-story.jpg', `Share to Instagram: the story picture (${igPicture.suggestedFilename()})`);
    await igTab.waitForLoadState();
    expect(igTab.url().startsWith('https://www.instagram.com/'), 'and Instagram opens to post it (on a computer)');
    await igTab.close();
    expect((await ana.evaluate(() => navigator.clipboard.readText())) === shareLinkUrl, 'the link is copied, for the Link sticker');
    await ana.getByTestId('share-note').waitFor({ timeout: 10000 });
    expect((await ana.getByTestId('share-note').innerText()).includes('Link sticker'), 'and it says how to add it');
    expect((await ana.getByTestId('share-to-facebook').count()) === 0, 'the other apps wait inside “Share image” and “Share link”');

    await ana.getByTestId('share-link-options').click();
    await ana.getByTestId('share-link-list').waitFor({ timeout: 10000 });
    const order = await ana.locator('[data-testid^="share-to-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('share-to-', '')));
    expect(order.slice(0, 5).join(',') === 'facebook,threads,whatsapp,x,telegram', `Share link: Facebook, Threads, WhatsApp, X, Telegram first (${order.join(', ')})`);
    const [fbTab] = await Promise.all([ana.context().waitForEvent('page', { timeout: 15000 }), ana.getByTestId('share-to-facebook').click()]);
    await fbTab.waitForLoadState();
    expect(fbTab.url() === `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareLinkUrl)}`, 'Facebook opens with the link');
    await fbTab.close();

    await ana.getByTestId('share-image-options').click();
    await ana.getByTestId('share-image-list').waitFor({ timeout: 10000 });
    expect((await ana.getByTestId('share-link-list').count()) === 0, 'one list open at a time');
    const [saved] = await Promise.all([ana.waitForEvent('download', { timeout: 30000 }), ana.getByTestId('share-save-image').click()]);
    expect(saved.suggestedFilename() === 'tripley-story.jpg', 'Share image → Save the picture');
    await ana.screenshot({ path: `${SHOTS}/01b-share-options.png` });

    console.log('3. Signed out, the public page shows only what Ana chose');
    const visitor = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
    visitor.on('pageerror', (e) => errors.push(`visitor: ${e.message}`));
    const res = await visitor.goto(`${BASE}/s/${anaCode}`);
    expect(res.status() === 200, 'the page opens without an account');
    expect(res.headers()['x-robots-tag'] === 'noindex, nofollow', 'kept out of search engines');
    const body = await visitor.locator('body').innerText();
    expect(body.includes('Lisbon long weekend') && body.includes('Lisbon, Portugal'), 'the trip’s name and destination');
    expect(body.includes('Sunset at Miradouro') && body.includes('Pastéis de Belém'), 'the sight and the food');
    expect(!body.includes('Hotel Avenida') && !body.includes('TP1350'), 'not the hotel or the flight');
    expect(!body.includes('Ana') && !body.includes('Costa'), 'nobody’s name');
    expect(body.includes('1–4 Aug 2026'), 'the dates');
    const ogImage = await visitor.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage.endsWith(`/s/${anaCode}/card.jpg?format=og`), 'a link-preview image');
    const img = visitor.getByTestId('share-photos').locator('img');
    expect((await img.count()) === 1, 'her one photo');
    const src = await img.first().getAttribute('src');
    expect(src.endsWith(`/s/${anaCode}/photo/0`) && !src.includes('storage'), 'served by this site by number, never as a storage link');
    const photoRes = await fetch(src);
    expect(photoRes.ok && (photoRes.headers.get('content-type') || '').startsWith('image/'), 'which loads');
    expect(photoRes.headers.get('cache-control') === 'no-store', 'and isn’t kept by browsers');
    expect((await fetch(`${BASE}/s/${anaCode}/photo/1`)).status === 404, 'only the photos she chose');
    await visitor.screenshot({ path: `${SHOTS}/02-public-page.png`, fullPage: true });

    console.log('4. The card, in each size');
    for (const [format, w, h] of [
      ['og', 1200, 630],
      ['story', 1080, 1920],
      ['square', 1080, 1080],
    ]) {
      const card = await fetch(`${BASE}/s/${anaCode}/card.jpg?format=${format}`);
      expect(card.status === 200 && card.headers.get('content-type') === 'image/jpeg', `${format}: a JPEG`);
      const bytes = Buffer.from(await card.arrayBuffer());
      const size = jpeg.decode(bytes, { useTArray: true });
      expect(size.width === w && size.height === h, `${format}: ${w}×${h}`);
      if (format === 'story') fs.writeFileSync(`${SHOTS}/03-card-story.jpg`, bytes);
    }

    console.log('5. Ben joins and makes his own link; Ana, as organizer, turns it off');
    const ben = await person(browser, 'Ben Ortiz', `ben.share.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    await ben.goto(`${BASE}/trip/${tripId}/share`);
    await ben.getByTestId('share-options').waitFor({ timeout: 15000 });
    expect((await ben.getByTestId(`share-photo-${file}`).count()) === 0, 'Ben can’t pick Ana’s photo');
    await ben.getByTestId('share-create').click();
    await ben.getByTestId('share-ready').waitFor({ timeout: 15000 });
    const benCode = await codeFrom(ben);
    expect((await ben.getByTestId(`share-link-${anaCode}`).count()) === 0, 'Ben doesn’t see Ana’s links');
    await ana.goto(`${BASE}/trip/${tripId}/share`);
    await ana.getByTestId(`share-link-${benCode}`).waitFor({ timeout: 15000 });
    expect((await ana.getByTestId(`share-link-${benCode}`).innerText()).includes('Ben'), 'Ana sees Ben’s link, with his name');
    await ana.getByTestId(`share-revoke-${benCode}`).click();
    await ana.getByTestId(`share-link-${benCode}`).getByText('Turned off').waitFor({ timeout: 10000 });
    const gone = await fetch(`${BASE}/s/${benCode}`);
    expect(gone.status === 404 && (await gone.text()).includes('This link isn’t available'), 'his page is gone');
    expect((await fetch(`${BASE}/s/${benCode}/card.jpg`)).status === 404, 'and so is its card');
    await ana.screenshot({ path: `${SHOTS}/04-links.png`, fullPage: true });

    console.log('6. Turning a link off stops its photos at once, even a copied photo address');
    const photoUrl = `${BASE}/s/${anaCode}/photo/0`;
    expect((await fetch(photoUrl)).status === 200, 'the photo loads while the link is on');
    await ana.getByTestId(`share-revoke-${anaCode}`).click();
    await ana.getByTestId(`share-link-${anaCode}`).getByText('Turned off').waitFor({ timeout: 10000 });
    expect((await fetch(photoUrl)).status === 404, 'and not a moment after it’s turned off');

    console.log('7. Older, shorter links: a last month, then gone');
    const legacyLive = 'aaaaaaaaaaaaaaa1';
    const legacyGone = 'aaaaaaaaaaaaaaa2';
    await db.query(
      `insert into public.trip_shares (trip_id, created_by, code, show_plan, expires_at) values ($1, $2, $3, true, now() + interval '20 days'), ($1, $2, $4, true, now() - interval '1 day')`,
      [tripId, anaId, legacyLive, legacyGone],
    );
    expect((await fetch(`${BASE}/s/${legacyLive}`)).status === 200, 'an older link still works within its 30 days');
    const expired = await fetch(`${BASE}/s/${legacyGone}`);
    expect(expired.status === 404 && (await expired.text()).includes('This link isn’t available'), 'an expired one looks like it never existed');
    await ana.reload();
    await ana.getByTestId(`share-expiry-${legacyLive}`).waitFor({ timeout: 15000 });
    expect((await ana.getByTestId(`share-expiry-${legacyLive}`).innerText()).includes('stops working on'), 'the app says when an older link stops, and offers a new one');
    expect((await ana.getByTestId(`share-link-${legacyGone}`).innerText()).includes('Expired'), 'and marks the expired one');

    console.log('8. Guessing codes goes nowhere: an address that keeps missing is cut off');
    let lastStatus = 0;
    for (let i = 0; i < 31; i += 1) lastStatus = (await fetch(`${BASE}/s/${String(i).padStart(32, 'f')}`)).status;
    expect(lastStatus === 429, `after 30 misses, the next request is refused (${lastStatus})`);
    expect((await fetch(`${BASE}/s/${legacyLive}`)).status === 429, 'even for a real link, for a while');
    const counted = (await db.query(`select count(*)::int as n from public.rate_hits where bucket like 'share-miss:%'`)).rows[0].n;
    expect(counted >= 1, 'counted in the database, so it holds across servers and restarts');
    const raw = (await db.query(`select count(*)::int as n from public.rate_hits where bucket like '%127.0.0.1%' or bucket like '%::1%'`)).rows[0].n;
    expect(raw === 0, 'visitor addresses are stored only as hashes');
    await db.query(`delete from public.rate_hits where bucket like 'share%'`);

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nShare: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
