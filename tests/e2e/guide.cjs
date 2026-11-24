/**
 * "Things to do", end to end: Ana's Lisbon trip shows a guide from
 * Wikivoyage (answered by the test) once she opens it, with its district pages: sights first, then
 * food. One tap puts a place on the bucket list, with its map point and
 * hours; it then shows as added. The credit links to the article. Only the
 * destination's name was sent. A place Wikivoyage doesn't know says so.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/guide.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'guide-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);

let n = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
async function shot(page, name) {
  n += 1;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${String(n).padStart(2, '0')}-${name}.png` });
}
const errors = [];

// Shaped like Wikivoyage's real answers (formatversion=2), Lisbon with one district page.
const ARTICLES = {
  Lisbon: `==See==
* {{see | name=Castelo de São Jorge | alt=St George's Castle | lat=38.7139 | long=-9.1335 | hours=Daily 09:00-21:00 | price=€15 | content=The castle on the hill, with the best views of the city. }}
* {{listing | type=see | name=Mosteiro dos Jerónimos | lat=38.6979 | long=-9.2063 | content=A stunning 16th-century monastery in [[Lisbon/Belém|Belém]]. }}
==Do==
* {{do | name=Tram 28 | content=The old yellow tram through Alfama. }}
Districts: [[Lisbon/Baixa]]`,
  'Lisbon/Baixa': `==Eat==
* {{eat | name=Leitaria Camponeza | address=Rua dos Sapateiros, 155 | lat=38.71165 | long=-9.13858 | hours=Daily 19:00-23:00 | content=A short menu of meat and fish, done well. }}
==Sleep==
* {{sleep | name=Hotel Not Shown | content=Hotels aren't ideas. }}`,
};
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'api-user-agent, accept', 'access-control-allow-methods': 'GET' };
const asked = [];
async function wikivoyage(route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const titles = new URL(req.url()).searchParams.get('titles') || '';
  asked.push(titles);
  const pages = titles.split('|').map((t) => (ARTICLES[t] ? { title: t, revisions: [{ slots: { main: { content: ARTICLES[t] } } }] } : { title: t, missing: true }));
  return route.fulfill({ status: 200, json: { query: { pages } }, headers: cors });
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana plans Lisbon');
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    await ctx.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [] }, headers: { 'access-control-allow-origin': '*' } }));
    // The destination photo isn't what this test is about: Wikipedia finds nothing here.
    await ctx.route('https://en.wikipedia.org/**', (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ json: { query: { pages: [] } }, headers: cors })));
    await ctx.route('https://en.wikivoyage.org/**', wikivoyage);
    const ana = await ctx.newPage();
    ana.on('dialog', (d) => d.accept());
    ana.on('pageerror', (e) => errors.push(e.message));
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.guide.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('guide-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon with a guide');
    await ana.getByTestId('trip-destination').fill('Lisbon, Portugal');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];

    console.log('2. The ideas tab offers the guide; nothing is asked until it opens');
    await ana.goto(`${BASE}/trip/${tripId}/ideas`);
    await ana.getByTestId('guide-open').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('guide-card').innerText()).includes('Things to do in Lisbon'), '"Things to do in Lisbon"');
    expect(asked.length === 0, 'Wikivoyage not asked before opening');
    await ana.getByTestId('guide-open').click();
    await ana.getByTestId('guide-item-Castelo de São Jorge').waitFor({ timeout: 15000 });
    // District pages linked anywhere in the article are read (here Belém, in a listing, and Baixa).
    expect(asked[0] === 'Lisbon' && asked[1] === 'Lisbon/Belém|Lisbon/Baixa', `the article, then its district pages in one request (${asked.join(', ')})`);
    expect((await ana.getByTestId('guide-item-Castelo de São Jorge').innerText()).includes('Daily 09:00-21:00'), 'sights first, with hours and price');
    expect((await ana.getByTestId('guide-item-Mosteiro dos Jerónimos').innerText()).includes('Belém'), 'links read as plain text');
    expect((await ana.getByTestId('guide-credit').innerText()).includes('Wikivoyage · CC BY-SA 4.0'), 'credited to Wikivoyage');
    await shot(ana, 'guide');

    console.log('3. One tap adds a place to the bucket list');
    await ana.getByText('Eat', { exact: true }).click();
    await ana.getByTestId('guide-add-Leitaria Camponeza').click();
    await ana.getByTestId('guide-added-Leitaria Camponeza').waitFor({ timeout: 15000 });
    const idea = (await db.query('select category, name, address, lat, lng, description from public.trip_suggestions where trip_id = $1', [tripId])).rows[0];
    expect(idea.category === 'food' && idea.name === 'Leitaria Camponeza', 'a food idea');
    expect(idea.address === 'Rua dos Sapateiros, 155' && Math.abs(idea.lat - 38.71165) < 1e-6, 'with its address and map point');
    expect(idea.description.includes('Hours: Daily 19:00-23:00') && idea.description.endsWith('(From Wikivoyage)'), 'hours, and where it came from');
    expect((await ana.getByTestId('guide-item-Hotel Not Shown').count()) === 0, 'hotels aren’t offered as ideas');
    await shot(ana, 'added');

    console.log('4. A place Wikivoyage doesn’t know');
    await db.query(`update public.trips set destination = 'Nowhere Bay' where id = $1`, [tripId]);
    await ana.goto(`${BASE}/trip/${tripId}/ideas`);
    await ana.getByText('Things to do in Nowhere Bay').waitFor({ timeout: 20000 });
    await ana.getByTestId('guide-open').click();
    await ana.getByTestId('guide-none').waitFor({ timeout: 15000 });
    expect(asked.every((t) => !/[@0-9a-f]{8}-[0-9a-f]{4}/.test(t)), 'only place names were ever sent');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nGuide: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
