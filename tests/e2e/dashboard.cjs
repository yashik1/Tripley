/**
 * The trip dashboard, end to end: "Needs you" lists what the trip is waiting
 * on from each person and opens the screen where it's done (a vote, a plan
 * to answer, a payment to confirm), and each goes away once done; the quick
 * actions change before, during and after the trip; and on the day, the plan
 * shows which stops are done, on now and next, with the free time between.
 *
 * Every browser runs in a time zone where it's daytime now (the trip uses
 * the same zone), so today's stops fit in the day whenever CI runs.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SHOTS=./dashboard-shots node tests/e2e/dashboard.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'dashboard-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const STYLE = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0ea' } }] };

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

/** The date and minute of the day in a time zone. */
function localNow(zone, at = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(at))
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
// One of these is always between 05:00 and 19:00 (their offsets span 21 hours).
const ZONE = ['UTC', 'Asia/Tokyo', 'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Pacific/Auckland', 'Asia/Dubai'].find((z) => {
  const m = localNow(z).minutes;
  return m >= 300 && m <= 1140;
});
const day = (offset) => {
  const d = new Date(`${localNow(ZONE).day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const errors = [];
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, timezoneId: ZONE });
  await ctx.route('https://tiles.openfreemap.org/**', (r) => (r.request().url().includes('/styles/') ? r.fulfill({ json: STYLE }) : r.fulfill({ status: 404 })));
  await ctx.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [] }, headers: { 'access-control-allow-origin': '*' } }));
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
async function signUp(page, name, email) {
  await page.goto(`${BASE}/sign-up`);
  await page.getByTestId('signup-name').fill(name);
  await page.getByTestId('signup-email').fill(email);
  await page.getByTestId('signup-password').fill('dashboard-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}
/**
 * Opens a page and reloads until `ready` holds: data changed straight in the
 * database shows once the app's saved copy (fresh for 20 seconds) is refetched.
 */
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
const visible = (page, id) => async () => (await page.getByTestId(id).count()) > 0;
/** Polls something (the database) until it holds. */
async function until(check, what, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  ok(what);
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log(`1. Ana starts a trip and Ben joins (time zone ${ZONE}, ${hhmm(localNow(ZONE).minutes)} there)`);
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.dash.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Porto weekend');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.dash.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    const benId = (await db.query('select user_id from public.trip_members where trip_id = $1 and user_id <> $2', [tripId, anaId])).rows[0].user_id;

    // In five days: a stop Ana planned, her poll, and a payment Ben says he made.
    await db.query('update public.trips set starts_on = $2, ends_on = $3, timezone = $4 where id = $1', [tripId, day(5), day(7), ZONE]);
    const stopId = (
      await db.query(`insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, created_by) values ($1, $2, 'Port tasting', '15:00', '16:00', $3) returning id`, [tripId, day(6), anaId])
    ).rows[0].id;
    const pollId = (await db.query(`insert into public.trip_polls (trip_id, created_by, question) values ($1, $2, 'Dinner on Saturday?') returning id`, [tripId, anaId])).rows[0].id;
    await db.query(`insert into public.poll_options (poll_id, trip_id, label, position) values ($1, $2, 'Fish', 0), ($1, $2, 'Pizza', 1)`, [pollId, tripId]);
    await db.query('insert into public.settlements (trip_id, from_user, to_user, amount_base_minor) values ($1, $2, $3, 2500)', [tripId, benId, anaId]);
    ok('dates, a stop, a poll and a payment are in');

    console.log('2. Before the trip, Ben’s overview: a vote and a plan to answer, and getting-ready actions');
    await openUntil(ben, `${BASE}/trip/${tripId}/overview`, visible(ben, 'needs-rsvp'), 'Ben’s Needs you');
    expect((await ben.getByTestId('needs-vote').innerText()).includes('Vote: Dinner on Saturday?'), 'Needs you: “Vote: Dinner on Saturday?”');
    expect((await ben.getByTestId('needs-rsvp').innerText()).includes('Are you in? Port tasting'), 'and “Are you in? Port tasting”');
    expect((await ben.getByTestId('needs-confirm_payment').count()) === 0, 'not the payment: that’s for Ana to confirm');
    expect((await ben.getByTestId('overview-actions-upcoming').count()) === 1 && (await ben.getByTestId('overview-packing').count()) === 1, 'actions for getting ready, including the packing list');
    await shot(ben, 'needs-you-ben');
    await ben.getByTestId('needs-rsvp').click();
    await ben.waitForURL(new RegExp(`/trip/${tripId}/plan/${stopId}`), { timeout: 15000 });
    ok('“Are you in?” opens the stop');

    console.log('3. Ben votes and says he’s going; both drop off');
    await ben.goto(`${BASE}/trip/${tripId}/polls`);
    await ben.getByTestId('poll-Dinner on Saturday?').getByTestId('poll-option-Fish').click();
    await until(async () => (await db.query('select count(*)::int as n from public.poll_votes where poll_id = $1 and user_id = $2', [pollId, benId])).rows[0].n === 1, 'his vote is saved');
    await ben.goto(`${BASE}/trip/${tripId}/plan`);
    await ben.getByTestId('stop-Port tasting').getByTestId('rsvp-going').click();
    await until(async () => (await db.query('select status from public.itinerary_rsvps where item_id = $1 and user_id = $2', [stopId, benId])).rows[0]?.status === 'going', 'and his answer');
    // Loaded (the Polls tile counts the open poll) and nothing waiting: the card is gone.
    await openUntil(
      ben,
      `${BASE}/trip/${tripId}/overview`,
      async () => (await ben.locator('body').innerText()).includes('1 open') && (await ben.getByTestId('needs-you').count()) === 0,
      'Ben’s Needs you to clear',
    );
    ok('Ben has nothing waiting: the card is gone');

    console.log('4. Ana confirms Ben’s payment from her Needs you');
    await openUntil(ana, `${BASE}/trip/${tripId}/overview`, visible(ana, 'needs-confirm_payment'), 'Ana’s payment to confirm');
    const pay = await ana.getByTestId('needs-confirm_payment').innerText();
    expect(pay.includes('Did Ben pay you') && pay.includes('25') && pay.includes('Soon'), `first, marked Soon: “${pay.split('\n')[0]}”`);
    expect((await ana.getByTestId('needs-rsvp').count()) === 0, 'no “Are you in?” for her own stop');
    await shot(ana, 'needs-you-ana');
    await ana.getByTestId('needs-confirm_payment').click();
    await ana.waitForURL(new RegExp(`/trip/${tripId}/balances`), { timeout: 15000 });
    await ana.getByRole('button', { name: 'Got it' }).click();
    await until(async () => (await db.query('select status from public.settlements where trip_id = $1', [tripId])).rows[0].status === 'confirmed', 'she confirms it');
    // Loaded (her own poll still waits for her vote) and the payment is gone.
    await openUntil(
      ana,
      `${BASE}/trip/${tripId}/overview`,
      async () => (await ana.getByTestId('needs-vote').count()) === 1 && (await ana.getByTestId('needs-confirm_payment').count()) === 0,
      'the payment to drop off',
    );
    ok('and it’s gone from Needs you; her own poll is still there');

    console.log('5. On the trip: today’s plan shows done, on now and next, with free time');
    const now = localNow(ZONE).minutes;
    await db.query('update public.trips set starts_on = $2, ends_on = $3 where id = $1', [tripId, day(0), day(2)]);
    const add = (title, from, to) =>
      db.query('insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, created_by) values ($1, $2, $3, $4, $5, $6)', [tripId, day(0), title, hhmm(from), hhmm(to), anaId]);
    await add('Bakery', now - 180, now - 120);
    await add('Bridge walk', now - 30, now + 30);
    await add('Lunch by the river', now + 90, now + 150);
    await openUntil(ana, `${BASE}/trip/${tripId}/plan`, visible(ana, 'stop-state-Bridge walk'), 'today’s timeline');
    expect((await ana.getByTestId('stop-state-Bakery').innerText()) === '✓ Done', 'the bakery is done');
    expect((await ana.getByTestId('stop-state-Bridge walk').innerText()) === 'On now', 'the bridge walk is on now');
    const next = await ana.getByTestId('stop-state-Lunch by the river').innerText();
    expect(/^Next · in 1 h (2\d|30) min$/.test(next), `lunch is next: “${next}”`);
    // On the web the clock icon is a font ligature, so its name ("schedule") comes first in the text.
    const free = (await ana.getByTestId('free-before-Lunch by the river').innerText()).replace(/\s+/g, ' ').trim();
    expect(free.endsWith(' 1 h free') || free === '1 h free', `an hour free before lunch: “${free}”`);
    await shot(ana, 'plan-today');
    await openUntil(ana, `${BASE}/trip/${tripId}/overview`, visible(ana, 'overview-actions-ongoing'), 'the on-the-trip actions');
    expect((await ana.getByTestId('overview-post').count()) === 1 && (await ana.getByTestId('overview-whos-where').count()) === 1, 'on the trip: post a photo, who’s where');
    expect((await ana.getByTestId('overview-packing').count()) === 0, 'no packing list action any more');
    await shot(ana, 'overview-ongoing');

    console.log('6. After the trip: settle up and memories first');
    await db.query('update public.trips set starts_on = $2, ends_on = $3 where id = $1', [tripId, day(-5), day(-3)]);
    await openUntil(ana, `${BASE}/trip/${tripId}/overview`, visible(ana, 'overview-actions-completed'), 'the after-the-trip actions');
    expect((await ana.locator('body').innerText()).includes('This trip has ended'), 'it says the trip has ended');
    expect((await ana.getByTestId('overview-settle').count()) === 1 && (await ana.getByTestId('overview-recap').count()) === 1, 'settle up and memories are offered');
    await shot(ana, 'overview-completed');
    await ana.getByTestId('overview-settle').click();
    await ana.waitForURL(new RegExp(`/trip/${tripId}/balances`), { timeout: 15000 });
    ok('Settle up opens the balances');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    csp.assertNone();
    console.log('\nDashboard: all checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
