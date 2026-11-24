/**
 * "Download photos (zip)", end to end: two photos posted on different days
 * come back as one zip, a folder per day, named by who posted them.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, DATABASE_URL, and SUPABASE_URL with SERVICE_ROLE_KEY (to put the
 * photos in storage as the app would).
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SUPABASE_URL=http://127.0.0.1:54321 SERVICE_ROLE_KEY=... node tests/e2e/album.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { unzipSync } = require('fflate');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const stamp = Date.now().toString(36);

const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
// A 1×1 JPEG.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  if (!process.env.SUPABASE_URL || !process.env.SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SERVICE_ROLE_KEY (supabase status).');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  const errors = [];
  try {
    console.log('1. Ana’s trip has two photo posts, on two days');
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true });
    const ana = await ctx.newPage();
    ana.on('pageerror', (e) => errors.push(e.message));
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.album.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('album-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Algarve');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    for (const [i, day] of [
      [1, '2026-08-01'],
      [2, '2026-08-02'],
    ]) {
      const path = `${tripId}/album-${i}-${stamp}.jpg`;
      const up = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/trip-photos/${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`, apikey: process.env.SERVICE_ROLE_KEY, 'Content-Type': 'image/jpeg' },
        body: JPEG,
      });
      if (!up.ok) throw new Error(`Upload failed (${up.status})`);
      const post = (await db.query(`insert into public.trip_posts (trip_id, author_id, kind, body, created_at) values ($1, $2, 'photos', 'Beach', $3) returning id`, [tripId, anaId, `${day}T12:00:00Z`])).rows[0].id;
      await db.query('insert into public.post_photos (post_id, trip_id, path, position) values ($1, $2, $3, 0)', [post, tripId, path]);
    }
    ok('two photos in the trip’s private folder');

    console.log('2. Memories → Download photos (zip)');
    await ana.goto(`${BASE}/trip/${tripId}/memories`);
    await ana.getByTestId('album-download').waitFor({ timeout: 15000 });
    const [download] = await Promise.all([ana.waitForEvent('download', { timeout: 30000 }), ana.getByTestId('album-download-button').click()]);
    expect(download.suggestedFilename() === 'Algarve photos.zip', `named after the trip (${download.suggestedFilename()})`);
    const zip = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    const names = Object.keys(zip).sort();
    expect(JSON.stringify(names) === JSON.stringify(['2026-08-01/01 Ana Costa.jpg', '2026-08-02/01 Ana Costa.jpg']), `a folder per day, by who posted (${names.join(', ')})`);
    expect(Buffer.from(zip[names[0]]).equals(JPEG), 'the photos themselves');
    await ana.getByTestId('album-note').waitFor({ timeout: 10000 });
    expect((await ana.getByTestId('album-note').innerText()).startsWith('2 photos'), '“2 photos, a folder per day.”');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nAlbum download: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
