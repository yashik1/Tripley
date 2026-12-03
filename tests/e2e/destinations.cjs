/**
 * Comparing destinations, end to end: Ana starts a "Where to?" poll of places
 * found by search (each with its map point; one typed without a point), Ana
 * and Ben rank them, and each adds what they think a place costs. The
 * comparison says who leads and how the winner is worked out, shows each
 * place per person for the trip's 4 days and 3 nights (the middle of what
 * people said, never a price), how that fits the budget, what nobody has
 * estimated yet and who said what. Only the organizer can make the leader
 * the trip's destination, which also sets its map point and time zone.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SHOTS=./destination-shots node tests/e2e/destinations.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'destination-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0ea' } }] };
const QUESTION = 'Where should we go?';
const LISBON = 'Lisbon, Portugal';
const PORTO = 'Porto, Portugal';
const SEVILLE = 'Seville';

let n = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
async function shot(page, name, testId) {
  n += 1;
  await page.waitForTimeout(400);
  const path = `${SHOTS}/${String(n).padStart(2, '0')}-${name}.png`;
  if (testId) await page.getByTestId(testId).screenshot({ path });
  else await page.screenshot({ path, fullPage: true });
}
const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

// Search results for the place fields: cities, as the "area" search returns them.
const feature = (lon, lat, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: props });
const PLACES = {
  lisb: [feature(-9.1366, 38.7078, { osm_type: 'R', osm_id: 5400890, osm_key: 'place', osm_value: 'city', type: 'city', name: 'Lisbon', state: 'Lisbon', country: 'Portugal', countrycode: 'PT' })],
  port: [feature(-8.6291, 41.1579, { osm_type: 'R', osm_id: 3372453, osm_key: 'place', osm_value: 'city', type: 'city', name: 'Porto', state: 'Porto', country: 'Portugal', countrycode: 'PT' })],
};

const errors = [];
const guides = [];
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'en-US' });
  await ctx.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().includes('/styles/') ? r.fulfill({ json: STYLE }) : r.fulfill({ status: 404 })));
  await ctx.route('https://photon.komoot.io/**', (r) => {
    const q = (new URL(r.request().url()).searchParams.get('q') || '').toLowerCase();
    const key = Object.keys(PLACES).find((k) => q.includes(k));
    r.fulfill({ json: { type: 'FeatureCollection', features: key ? PLACES[key] : [] }, headers: { 'access-control-allow-origin': '*' } });
  });
  // The destination photo lookup: nothing found, so no photo (and no request leaves the test).
  await ctx.route('https://en.wikipedia.org/**', (r) => r.fulfill({ json: { query: { pages: {} } }, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://commons.wikimedia.org/**', (r) => r.fulfill({ json: { query: { pages: {} } }, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://en.wikivoyage.org/**', (r) => {
    guides.push(r.request().url());
    r.fulfill({ status: 200, body: '<html><body>Guide</body></html>', headers: { 'content-type': 'text/html' } });
  });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
async function signUp(page, name, email) {
  await page.goto(`${BASE}/sign-up`);
  await page.getByTestId('signup-name').fill(name);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill('compare-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}
/** Opens a page and reloads until `ready` holds (the app's saved copy is fresh for 20 seconds). */
async function openUntil(page, url, ready, what, timeout = 60000) {
  await page.goto(url);
  const until = Date.now() + timeout;
  for (;;) {
    await page.waitForTimeout(1500);
    if (await ready()) return;
    if (Date.now() > until) throw new Error(`Timed out waiting for: ${what}`);
    await page.waitForTimeout(3500);
    await page.reload();
  }
}
const textOf = async (page, id) => ((await page.getByTestId(id).count()) ? (await page.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim() : '');
async function until(check, what, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  ok(what);
}
async function pickPlace(page, i, typed) {
  await page.getByTestId(`poll-place-${i}`).fill(typed);
  await page.getByTestId(`poll-place-${i}-result-0`).click({ timeout: 10000 });
}
async function rank(page, url, labels) {
  await page.goto(url);
  const poll = page.getByTestId(`poll-${QUESTION}`);
  await poll.waitFor({ timeout: 15000 });
  for (const l of labels) await poll.getByTestId(`poll-option-${l}`).click();
  await poll.getByTestId('poll-rank-save').click();
  await poll.getByTestId('poll-rank-save').waitFor({ state: 'detached', timeout: 10000 });
}
async function estimate(page, label, { travel = '', night = '', day: perDay = '', hours = '', note = '' }) {
  await page.getByTestId(`compare-estimate-${label}`).click();
  const form = page.getByTestId(`estimate-form-${label}`);
  await form.getByTestId('estimate-travel').fill(travel);
  await form.getByTestId('estimate-night').fill(night);
  await form.getByTestId('estimate-day').fill(perDay);
  await form.getByTestId('estimate-hours').fill(hours);
  await form.getByTestId('estimate-note').fill(note);
  await form.getByTestId('estimate-save').click();
  await form.waitFor({ state: 'detached', timeout: 10000 });
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana and Ben, four days in May with €500 each to spend, but where?');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.compare.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Spring weekend away');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.compare.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    await db.query('update public.trips set base_currency = $2, budget_minor = 100000, starts_on = $3, ends_on = $4 where id = $1', [tripId, 'EUR', day(40), day(43)]);
    ok('a €1,000 budget for two, and dates but no destination');

    console.log('2. Ana starts a “Where to?” poll of places she searched for');
    await openUntil(ana, `${BASE}/trip/${tripId}/polls`, async () => (await ana.getByTestId('where-to-card').count()) === 1, 'the “Where to?” card');
    await ana.getByTestId('start-where-to').click();
    await ana.getByTestId('poll-place-0').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('poll-question').inputValue()) === QUESTION, 'the question is filled in');
    await pickPlace(ana, 0, 'Lisb');
    await pickPlace(ana, 1, 'Port');
    await ana.getByTestId('poll-add-option').click();
    await ana.getByTestId('poll-place-2').fill(SEVILLE); // typed, not picked: no map point
    expect((await ana.getByTestId('poll-ranked').count()) === 0, 'no ranked switch: a “Where to?” poll is always ranked');
    // How the votes are counted: points by default, explained before the poll goes out.
    await ana.getByTestId('poll-rule-firsts').click();
    expect((await textOf(ana, 'poll-rule-help')).startsWith('The place most people put first wins'), 'most first choices, explained');
    await ana.getByTestId('poll-rule-points').click();
    expect((await textOf(ana, 'poll-rule-help')).startsWith('A first choice scores most'), 'points for every place, explained');
    await shot(ana, 'where-to-form');
    await ana.getByTestId('save-poll').click();
    await ana.getByTestId(`poll-${QUESTION}`).waitFor({ timeout: 15000 });
    const poll = (await db.query(`select id, kind, ranked, count_rule from public.trip_polls where trip_id = $1`, [tripId])).rows[0];
    expect(poll.kind === 'destination' && poll.ranked === true && poll.count_rule === 'points', 'saved as a ranked “Where to?” poll, counted by points');
    const points = (await db.query('select label, lat, lng from public.poll_options where poll_id = $1 order by position', [poll.id])).rows;
    expect(
      JSON.stringify(points.map((p) => [p.label, p.lat === null ? null : Math.round(p.lat * 100) / 100])) === JSON.stringify([[LISBON, 38.71], [PORTO, 41.16], [SEVILLE, null]]),
      `each place with the map point picked: ${JSON.stringify(points)}`,
    );
    const pollUrl = `${BASE}/trip/${tripId}/poll/${poll.id}`;
    expect((await ana.getByTestId(`poll-${QUESTION}`).getByTestId('poll-compare').count()) === 1, 'the poll links to “Compare places”');

    console.log('3. They rank the places');
    await rank(ana, `${BASE}/trip/${tripId}/polls`, [PORTO, LISBON, SEVILLE]);
    await rank(ben, `${BASE}/trip/${tripId}/polls`, [PORTO, SEVILLE]);
    await until(async () => Number((await db.query('select count(*) from public.poll_votes where poll_id = $1', [poll.id])).rows[0].count) === 5, 'both rankings are saved');

    console.log('4. Ana compares them and adds her estimates');
    await ana.getByTestId(`poll-${QUESTION}`).getByTestId('poll-compare').click();
    await ana.waitForURL(new RegExp(`/poll/${poll.id}`), { timeout: 15000 });
    await ana.getByTestId('destination-compare').waitFor({ timeout: 15000 });
    // Porto: 3 + 3; Lisbon: 2; Seville: 1 + 2.
    expect((await textOf(ana, 'compare-headline')) === `${PORTO} leads with 6 points (first choice for 2 of 2), and it’s in everyone’s top 2`, 'who leads, and that everyone can live with it');
    expect((await textOf(ana, 'compare-voted')) === '2 of 2 voted', '2 of 2 voted');
    const rule = await textOf(ana, 'compare-rule');
    expect(rule.startsWith('How it’s decided: Points for every place') && rule.includes('With 3 places, a first choice scores 3 points, a second 2'), 'how the winner is worked out');
    expect((await textOf(ana, 'compare-length')).includes('not prices') && (await textOf(ana, 'compare-length')).includes('per person for 4 days and 3 nights.'), 'estimates, not prices, for the trip’s length');
    expect((await textOf(ana, `compare-votes-${SEVILLE}`)) === '3 points · 0 first choices · your #3', 'Seville: 3 points, her #3');
    await estimate(ana, PORTO, { travel: '120', night: '60', day: '45', hours: '2', note: 'Flights from Stansted' });
    // 120 + 3 × 60 + 4 × 45 = 480.
    expect((await textOf(ana, `compare-total-${PORTO}`)).startsWith('about €480.00 each'), 'Porto: about €480.00 each');
    expect((await textOf(ana, `compare-budget-${PORTO}`)) === '✓ fits the budget, €20.00 to spare each', 'fits the €500 each');
    expect((await textOf(ana, `compare-parts-${PORTO}`)) === 'getting there €120.00 · a night €60.00 · a day €45.00 · about 2 h to get there', 'and what it’s made of');
    const by = await textOf(ana, `compare-by-${PORTO}`);
    expect(by.startsWith('Estimated by You (') && by.includes('“Flights from Stansted”'), `who said it, and where from: “${by}”`);
    await estimate(ana, LISBON, { night: '90' });
    const lisbon = await textOf(ana, `compare-total-${LISBON}`);
    expect(lisbon.startsWith('about €270.00 each') && lisbon.includes('Not counted yet: getting there, a day (nobody has estimated it)'), `Lisbon says what’s missing: “${lisbon}”`);
    expect((await ana.getByTestId(`compare-total-${SEVILLE}`).count()) === 0 && (await ana.locator(`[data-testid="compare-place-${SEVILLE}"]`).innerText()).includes('No estimates yet.'), 'Seville: no estimates yet');
    expect((await ana.getByTestId(`compare-guide-${PORTO}`).count()) === 1, 'a Wikivoyage guide for each place');

    console.log('5. Ben adds his, and the middle of both is used');
    await openUntil(ben, pollUrl, async () => (await textOf(ben, `compare-by-${PORTO}`)).includes('Ana ('), 'Ana’s estimates on Ben’s screen');
    expect((await ben.getByTestId(`compare-choose-${PORTO}`).count()) === 0, 'only the organizer can pick the destination');
    await estimate(ben, PORTO, { travel: '160', night: '80', day: '55', hours: '3' });
    // Middles: getting there 140, a night 70, a day 50: 140 + 210 + 200 = 550.
    expect((await textOf(ben, `compare-total-${PORTO}`)).startsWith('about €550.00 each'), 'Porto now about €550.00 each');
    expect((await textOf(ben, `compare-budget-${PORTO}`)) === '⚠ €50.00 over the budget each', 'and €50.00 over the budget each');
    expect((await textOf(ben, `compare-parts-${PORTO}`)).endsWith('(the middle of 2 estimates)'), 'the middle of 2 estimates');
    const both = await textOf(ben, `compare-by-${PORTO}`);
    expect(both.startsWith('Estimated by You (') && both.includes(', Ana (') && both.includes('“Flights from Stansted”'), `newest first: “${both}”`);
    const rows = (await db.query('select count(*) from public.destination_estimates where trip_id = $1', [tripId])).rows[0].count;
    expect(Number(rows) === 3, 'three estimates saved, each by its own person');
    await shot(ben, 'compare-ben', 'destination-compare');
    await ben.getByTestId(`compare-guide-${PORTO}`).click();
    await until(async () => guides.some((u) => u.endsWith('/wiki/Porto')), 'the guide opens Porto on Wikivoyage');

    console.log('6. Ana makes Porto the destination');
    await openUntil(ana, pollUrl, async () => (await textOf(ana, `compare-total-${PORTO}`)).startsWith('about €550.00'), 'Ben’s estimate on Ana’s screen');
    await ana.getByTestId(`compare-choose-${PORTO}`).click();
    await until(
      async () => {
        const t = (await db.query('select destination, destination_lat, timezone from public.trips where id = $1', [tripId])).rows[0];
        return t.destination === PORTO && Math.abs(t.destination_lat - 41.1579) < 0.001 && t.timezone === 'Europe/Lisbon';
      },
      'the trip’s destination, map point and time zone are set',
    );
    await ana.getByTestId(`compare-chosen-${PORTO}`).waitFor({ timeout: 15000 });
    expect((await ana.getByTestId(`compare-choose-${PORTO}`).count()) === 0, 'and it says so');
    await shot(ana, 'compare-chosen');
    await ana.emulateMedia({ colorScheme: 'dark' });
    await ana.waitForTimeout(600);
    await shot(ana, 'compare-dark', 'destination-compare');
    await ana.emulateMedia({ colorScheme: 'light' });

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    csp.assertNone();
    console.log('\nDestination comparison: all checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
