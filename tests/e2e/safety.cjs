/**
 * Safety, end to end: emergency numbers for the destination (Wikidata,
 * mocked here), a private safety card and a shared one, and "Everyone OK?"
 * with "I need help".
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/safety.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'safety-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);

const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
const errors = [];
const asked = [];
/** Wikidata, as it answers for Lisbon: Portugal (Q45), emergency number 112. */
async function fakeWikidata(route) {
  const u = new URL(route.request().url());
  const p = u.searchParams;
  asked.push(p.get('search') || p.get('ids'));
  let body;
  if (p.get('action') === 'wbsearchentities') body = { search: [{ id: 'Q597' }] };
  else if (p.get('ids') === 'Q597') body = { entities: { Q597: { id: 'Q597', claims: { P17: [{ mainsnak: { datavalue: { value: { id: 'Q45' } } } }] } } } };
  else if (p.get('ids') === 'Q45')
    body = { entities: { Q45: { id: 'Q45', labels: { en: { value: 'Portugal' } }, claims: { P2852: [{ mainsnak: { datavalue: { value: { id: 'Q1061257' } } } }] } } } };
  else body = { entities: { Q1061257: { id: 'Q1061257', labels: { en: { value: '112' } } } } };
  await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
}
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  await ctx.route('https://www.wikidata.org/**', fakeWikidata);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
async function signUp(page, name, email) {
  await page.goto(`${BASE}/sign-up`);
  await page.getByTestId('signup-name').fill(name);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill('safety-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana plans Lisbon; Ben joins');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.safety.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    await db.query(`update public.trips set destination = 'Lisbon, Portugal' where id = $1`, [tripId]);
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.safety.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });

    console.log('2. Emergency numbers for the destination, credited');
    await ana.goto(`${BASE}/trip/${tripId}/overview`);
    await ana.getByTestId('overview-safety').click();
    await ana.getByTestId('emergency-112').waitFor({ timeout: 15000 });
    const card = await ana.getByTestId('emergency-numbers').innerText();
    expect(card.includes('Portugal') && card.includes('Wikidata') && card.includes('check locally'), 'Portugal: 112, from Wikidata, “check locally”');
    expect((await ana.locator('body').innerText()).includes('Tripley isn’t an emergency service'), 'and it says Tripley isn’t an emergency service');
    expect(asked[0] === 'Lisbon', 'only the place’s name was sent');
    await ana.screenshot({ path: `${SHOTS}/01-safety.png` });

    console.log('3. Ana’s card stays hers; Ben shares his');
    await ana.getByTestId('safety-contact-name').fill('Rui Costa');
    await ana.getByTestId('safety-contact-phone').fill('+351 912 345 678');
    await ana.getByTestId('safety-medical').fill('Penicillin allergy');
    await ana.getByTestId('safety-save').click();
    await ana.getByText('Saved.').waitFor({ timeout: 10000 });
    await ben.goto(`${BASE}/trip/${tripId}/safety`);
    await ben.getByTestId('safety-card').waitFor({ timeout: 15000 });
    expect((await ben.getByTestId('safety-shared-Ana Costa').count()) === 0, 'Ben can’t see Ana’s card');
    await ben.getByTestId('safety-contact-name').fill('Maria Ortiz');
    await ben.getByTestId('safety-share').click();
    await ben.getByTestId('safety-save').click();
    await ben.getByText('Saved.').waitFor({ timeout: 10000 });
    const benShared = (await db.query(`select s.shared from public.trip_safety s join public.profiles p on p.id = s.user_id where s.trip_id = $1 and p.display_name = 'Ben Ortiz'`, [tripId])).rows[0];
    expect(benShared?.shared === true, 'Ben’s card is saved as shared');
    await ana.reload();
    await ana.getByTestId('safety-shared-Ben Ortiz').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('safety-shared-Ben Ortiz').innerText()).includes('Maria Ortiz'), 'Ana sees the card Ben shared');

    console.log('4. “Everyone OK?”, and Ben needs help');
    await ana.getByTestId('checkin-ask').click();
    await ana.getByTestId('checkin-safe').waitFor({ timeout: 10000 });
    const benId = (await db.query(`select user_id from public.trip_members where trip_id = $1 and role = 'member'`, [tripId])).rows[0].user_id;
    expect((await db.query(`select count(*)::int as n from public.notifications where user_id = $1 and kind = 'checkin_request'`, [benId])).rows[0].n === 1, 'Ben is asked');
    await ben.reload();
    await ben.getByTestId('checkin-help').waitFor({ timeout: 15000 });
    await ben.getByTestId('checkin-note').fill('Lost my phone at Rossio');
    await ben.getByTestId('checkin-help').click();
    await ben.getByText('⚠️ Needs help: Lost my phone at Rossio').waitFor({ timeout: 10000 });
    const anaId = (await db.query(`select organizer_id from public.trips where id = $1`, [tripId])).rows[0].organizer_id;
    expect((await db.query(`select body from public.notifications where user_id = $1 and kind = 'checkin_help'`, [anaId])).rows[0]?.body === 'Ben Ortiz needs help: Lost my phone at Rossio', 'Ana is told at once');
    await ana.reload();
    await ana.getByText('⚠️ Needs help: Lost my phone at Rossio').waitFor({ timeout: 15000 });
    await ana.screenshot({ path: `${SHOTS}/02-checkin.png` });
    ok('and sees it on the page');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nSafety: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
