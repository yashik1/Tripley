/**
 * Ask about this trip, end to end: the trip check (no AI) shows what's still
 * open from what each person can see, and links to where it's sorted out.
 * The AI (mocked here: the local Supabase runs no edge functions) is sent
 * only the trip id, the question and a request id; its answer says when the
 * trip was read, and its suggestions are marked "not booked". One goes into
 * the plan only after a confirmation; a dismissed one never does. When the
 * AI fails, or is switched off, the trip check still works.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SHOTS=./ask-shots node tests/e2e/ask.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'ask-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0ea' } }] };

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
const START = day(20);
const MIDDLE = day(21);
const END = day(22);

const errors = [];
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'en-US' });
  await ctx.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().includes('/styles/') ? r.fulfill({ json: STYLE }) : r.fulfill({ status: 404 })));
  await ctx.route('https://en.wikipedia.org/**', (r) => r.fulfill({ json: { query: { pages: {} } }, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://commons.wikimedia.org/**', (r) => r.fulfill({ json: { query: { pages: {} } }, headers: { 'access-control-allow-origin': '*' } }));
  await ctx.route('https://api.met.no/**', (r) => r.fulfill({ status: 404 }));
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
async function signUp(page, name, email) {
  await page.goto(`${BASE}/sign-up`);
  await page.getByTestId('signup-name').fill(name);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill('ask-trip-2026-ok');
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
const allow = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana and Ben, three days in Porto: a clash on day one, one night booked, one booked only by Ben, privately');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.ask.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Porto long weekend');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.ask.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    const [anaId, benId] = (await db.query('select user_id from public.trip_members where trip_id = $1 order by joined_at', [tripId])).rows.map((r) => r.user_id);
    await db.query(`update public.trips set base_currency = 'EUR', budget_minor = 100000, destination = 'Porto, Portugal', starts_on = $2, ends_on = $3 where id = $1`, [tripId, START, END]);
    await db.query(`insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, created_by) values ($1, $2, 'Ribeira walk', '10:00', '12:00', $3), ($1, $2, 'Tram 22', '11:00', '11:30', $3)`, [tripId, START, anaId]);
    await db.query(`insert into public.trip_bookings (trip_id, kind, title, start_day, end_day, created_by) values ($1, 'stay', 'Casa Ribeira', $2, $3, $4)`, [tripId, START, MIDDLE, anaId]);
    await db.query(`insert into public.trip_bookings (trip_id, kind, title, start_day, end_day, private, created_by) values ($1, 'stay', 'Ben’s friend’s flat', $2, $3, true, $4)`, [tripId, MIDDLE, END, benId]);
    ok('three days, two stops at the same time, a shared stay for the first night and Ben’s private one for the second');

    console.log('2. Ana opens “Ask about this trip” from the plan');
    await openUntil(ana, `${BASE}/trip/${tripId}/plan`, async () => (await ana.getByTestId('ask-trip').count()) === 1, 'the plan tab');
    await ana.getByTestId('ask-trip').click();
    await ana.getByTestId('trip-check').waitFor({ timeout: 20000 });
    expect((await textOf(ana, 'trip-check-empty_days')).includes('2 days with nothing planned'), 'two days with nothing planned');
    expect((await textOf(ana, 'trip-check-nights')).includes('1 night without a place to stay'), 'one night without a stay Ana can see');
    expect((await textOf(ana, 'trip-check-nights')).includes('no stay booked that you can see'), 'and it says it only counts what she can see');
    expect((await textOf(ana, 'trip-check-clashes')).includes('2 stops overlap') && (await textOf(ana, 'trip-check-clashes')).includes('Ribeira walk and Tram 22'), 'the clash, by name');
    expect((await ana.getByTestId('trip-check-budget').count()) === 0 && (await ana.getByTestId('trip-check-dates').count()) === 0, 'nothing about money or dates');
    expect((await textOf(ana, 'trip-check-asof')).startsWith('Worked out on this device, without AI, from the trip as loaded at'), 'labelled as worked out without AI, with the time');
    expect((await textOf(ana, 'ask-privacy')).includes('Not anyone’s name, location, private bookings or documents'), 'what the AI reads, and doesn’t, before asking');
    await shot(ana, 'ask-check');
    await ana.getByTestId('trip-check-open-nights').click();
    await ana.waitForURL((u) => u.pathname.endsWith(`/trip/${tripId}/bookings`), { timeout: 15000 });
    ok('“Open” goes to the bookings');

    console.log('3. Ben’s check counts his private stay');
    await openUntil(ben, `${BASE}/trip/${tripId}/ask`, async () => (await ben.getByTestId('trip-check').count()) === 1, 'Ben’s trip check');
    expect((await ben.getByTestId('trip-check-nights').count()) === 0 && (await ben.getByTestId('trip-check-clashes').count()) === 1, 'no missing night for Ben, the same clash');

    console.log('4. Ana asks the AI');
    let sent = null;
    let fail = false;
    await ana.route('**/functions/v1/trip-copilot', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: allow });
      sent = route.request().postDataJSON();
      if (fail) return route.fulfill({ status: 503, headers: allow, json: { error: { code: 'ai_unavailable', message: 'The AI is busy right now. Try again in a few minutes.' } } });
      await route.fulfill({
        headers: allow,
        json: {
          scans_left: 14,
          answer: {
            answer: 'Casa Ribeira covers the first night. The second night has no stay booked yet, and the last two days are open.',
            suggestions: [
              { day: MIDDLE, title: 'Port wine cellar tour', starts_at: '15:00', ends_at: '16:30', place_name: 'Vila Nova de Gaia', why: 'The second day is empty, and it’s on the bucket list.' },
              { day: END, title: 'Serralves gardens', starts_at: '10:00', ends_at: '12:00', place_name: null, why: null },
            ],
            as_of: new Date().toISOString(),
          },
        },
      });
    });
    await ana.goto(`${BASE}/trip/${tripId}/ask`);
    await ana.getByTestId('ask-example-0').click();
    expect((await ana.getByTestId('ask-question').inputValue()) === 'What’s left to book?', 'an example fills in the question');
    await ana.getByTestId('ask-send').click();
    await ana.getByTestId('ask-answer').waitFor({ timeout: 15000 });
    expect(
      JSON.stringify(Object.keys(sent).sort()) === JSON.stringify(['question', 'request_id', 'trip_id']) && sent.trip_id === tripId && sent.question === 'What’s left to book?',
      'the app sends only the trip, the question and a request id: the server reads the rest as Ana',
    );
    expect((await textOf(ana, 'ask-answer-text')).startsWith('Casa Ribeira covers the first night.'), 'the answer');
    expect((await textOf(ana, 'ask-answer-asof')).startsWith('Based on your trip as of'), 'and when the trip was read');
    expect((await textOf(ana, 'ask-suggestion-0')).startsWith('Suggestion · not in the plan, not booked'), 'a suggestion says it isn’t booked');
    await shot(ana, 'ask-answer');

    console.log('5. One suggestion goes in after a yes; the other is dismissed');
    await ana.getByTestId('ask-add-0').click();
    await until(
      async () => {
        const r = (await db.query(`select day::text, starts_at::text, ends_at::text, place_name, notes, created_by from public.itinerary_items where trip_id = $1 and title = 'Port wine cellar tour'`, [tripId])).rows;
        return r.length === 1 && r[0].day === MIDDLE && r[0].starts_at.startsWith('15:00') && r[0].ends_at.startsWith('16:30') && r[0].place_name === 'Vila Nova de Gaia' && r[0].notes.startsWith('The second day is empty') && r[0].created_by === anaId;
      },
      'added to the plan once, as Ana, with the day, times, place and why',
    );
    await until(async () => (await textOf(ana, 'ask-suggestion-0')).startsWith('Suggestion · added to the plan, not booked'), 'and the card says so');
    expect((await ana.getByTestId('ask-add-0').count()) === 0, 'no second “Add”');
    await ana.getByTestId('ask-dismiss-1').click();
    expect((await ana.getByTestId('ask-suggestion-1').count()) === 0, 'the dismissed one is gone');
    expect((await db.query(`select 1 from public.itinerary_items where trip_id = $1 and title = 'Serralves gardens'`, [tripId])).rowCount === 0, 'and never reached the plan');
    await ana.emulateMedia({ colorScheme: 'dark' });
    await ana.waitForTimeout(600);
    await shot(ana, 'ask-dark');
    await ana.emulateMedia({ colorScheme: 'light' });
    await openUntil(ana, `${BASE}/trip/${tripId}/ask`, async () => (await textOf(ana, 'trip-check-empty_days')).includes('1 day with nothing planned'), 'the check after adding the stop');
    ok('the trip check now has one empty day');

    console.log('6. When the AI fails, the trip check still works');
    fail = true;
    await ana.getByTestId('ask-question').fill('Is anything still open?');
    await ana.getByTestId('ask-send').click();
    await ana.getByText('The AI is busy right now. Try again in a few minutes. The trip check above doesn’t need the AI.').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('trip-check').count()) === 1, 'the error says so, and the check is still there');

    // The app keeps the feature switches for 5 minutes (saved across reloads), so this is
    // checked by a friend who opens the app after the switch: Cal, in a fresh browser.
    console.log('7. AI switched off: Cal, who joins now, still gets the trip check');
    await db.query(`update public.trip_feature_catalog set enabled = false where feature_key = 'ai_helpers'`);
    try {
      const cal = await person(browser);
      await signUp(cal, 'Cal Reyes', `cal.ask.${stamp}@example.com`);
      await cal.goto(`${BASE}/join/${code}`);
      await cal.getByTestId('join-trip').click();
      await cal.getByTestId('trip-overview').waitFor({ timeout: 20000 });
      await openUntil(cal, `${BASE}/trip/${tripId}/ask`, async () => (await cal.getByText('The AI is switched off for now').count()) === 1, 'the AI is off for Cal');
      expect((await cal.getByTestId('ask-question').count()) === 0 && (await cal.getByTestId('trip-check').count()) === 1, 'no question box, the trip check stays');
      expect((await textOf(cal, 'trip-check-nights')).includes('1 night without a place to stay'), 'and, like Ana, Cal can’t see Ben’s private stay');
      await shot(cal, 'ask-off');
    } finally {
      await db.query(`update public.trip_feature_catalog set enabled = true where feature_key = 'ai_helpers'`);
    }

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    csp.assertNone();
    console.log('\nAsk about this trip: all checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
