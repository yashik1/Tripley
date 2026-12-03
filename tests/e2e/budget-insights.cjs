/**
 * Budget insights on the bills tab, end to end: on the third day of a
 * five-day trip with a €1,000 budget, the "Spending" card shows what the
 * group can still spend each day, that at this pace the trip goes over, a
 * bar for each day so far against the daily budget (tap or hover a day for
 * its details, or show them as a list), your share against the budget, and
 * what the stops still to come cost each: converted at the rate of the
 * group's own bills, never guessed. Before the trip, it's the budget per day.
 *
 * The browsers run in a time zone where it's daytime now (the trip uses the
 * same zone), so "today" is the same day for the app and the test.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... SHOTS=./budget-shots node tests/e2e/budget-insights.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'budget-shots';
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
  else await page.screenshot({ path });
}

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

const errors = [];
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, timezoneId: ZONE, locale: 'en-US' });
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
  await page.getByTestId('signup-password').fill('budget-2026-ok');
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

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log(`1. Ana and Ben on a five-day trip, on its third day (time zone ${ZONE})`);
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.budget.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon long weekend');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.budget.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    const benId = (await db.query('select user_id from public.trip_members where trip_id = $1 and user_id <> $2', [tripId, anaId])).rows[0].user_id;

    await db.query('update public.trips set base_currency = $2, budget_minor = 100000, starts_on = $3, ends_on = $4, timezone = $5 where id = $1', [tripId, 'EUR', day(-2), day(2), ZONE]);
    const addBill = async (title, billDay, total, category, currency = 'EUR', fx = 1, totalMinor = total) => {
      const id = (
        await db.query(
          `insert into public.bills (trip_id, paid_by, created_by, title, bill_date, currency, fx_rate, split_mode, subtotal_minor, total_minor, total_base_minor, category)
           values ($1, $2, $2, $3, $4, $5, $6, 'equal', $7, $7, $8, $9) returning id`,
          [tripId, anaId, title, billDay, currency, fx, totalMinor, total, category],
        )
      ).rows[0].id;
      await db.query(
        'insert into public.bill_shares (bill_id, user_id, amount_minor, amount_base_minor) values ($1, $2, $3, $4), ($1, $5, $6, $7)',
        [id, anaId, Math.floor(totalMinor / 2), Math.floor(total / 2), benId, totalMinor - Math.floor(totalMinor / 2), total - Math.floor(total / 2)],
      );
    };
    await addBill('Flat in Alfama', day(-10), 40000, 'stay'); // booked ahead
    await addBill('Dinner', day(-2), 6000, 'food');
    await addBill('Taxi from the airport', day(-2), 4000, 'transport');
    await addBill('Boat trip', day(-1), 14000, 'activities');
    await addBill('Coffee', day(0), 3000, 'food');
    await addBill('Sintra tour', day(2), 13000, 'activities'); // paid ahead for the last day
    const stop = async (title, stopDay, cost, currency) =>
      (
        await db.query('insert into public.itinerary_items (trip_id, day, title, cost_minor, cost_currency, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [
          tripId,
          stopDay,
          title,
          cost,
          currency,
          anaId,
        ])
      ).rows[0].id;
    await stop('Castle', day(-1), 999, 'EUR'); // already been
    await stop('Tram 28', day(1), 1500, 'EUR');
    await stop('Fado night', day(1), 2000, 'GBP'); // nobody has paid in pounds yet
    const cooking = await stop('Cooking class', day(2), 3000, 'EUR');
    await db.query(`insert into public.itinerary_rsvps (item_id, trip_id, user_id, status) values ($1, $2, $3, 'not_going')`, [cooking, tripId, anaId]);
    ok('a €1,000 budget, six bills (one booked ahead, one paid ahead), and four priced stops');

    console.log('2. Ana’s bills tab: what’s left per day, and where the pace leads');
    await openUntil(ana, `${BASE}/trip/${tripId}/bills`, async () => (await textOf(ana, 'insight-planned')).length > 0, 'the Spending card');
    const allowance = await textOf(ana, 'insight-allowance');
    // €1,000 − €800 spent = €200 over today and the two days after.
    expect(allowance.includes('€66.66 a day') && allowance.includes('left for the 3 days to go, today included') && allowance.includes('€33.33 each'), `“${allowance}”`);
    const pace = await textOf(ana, 'insight-pace');
    // €240 over the first two days; the rest at €120 a day (the last day already has €130): €1,010.
    expect(pace.includes('Heading over budget') && pace.includes('€120.00 a day over the first 2 days') && pace.includes('about €1,010.00') && pace.includes('€10.00 over'), `“${pace}”`);

    console.log('3. A bar for each day so far, against the daily budget');
    for (const [offset, there] of [[-2, true], [-1, true], [0, true], [1, false]]) {
      expect((await ana.getByTestId(`insight-day-${day(offset)}`).count()) === (there ? 1 : 0), `${there ? 'a bar' : 'no bar yet'} for ${day(offset)}`);
    }
    expect((await textOf(ana, 'insight-daily-budget')) === 'Daily budget €120.00', 'the daily budget line: (€1,000 − €400 booked ahead) ÷ 5 days');
    expect((await ana.locator('[data-testid="insight-chart"]').innerText()).includes('Plus €400.00 paid before the trip'), 'what was paid before the trip is mentioned, not drawn');
    const today = await textOf(ana, 'insight-readout');
    expect(today.includes('(today)') && today.includes('€30.00 · 1 bill') && today.includes('€90.00 under the day’s budget'), `today first: “${today}”`);
    await shot(ana, 'spending-card', 'budget-insights');
    await ana.getByTestId(`insight-day-${day(-1)}`).click();
    const boat = await textOf(ana, 'insight-readout');
    expect(boat.includes('€140.00 · 1 bill') && boat.includes('€20.00 over the day’s budget'), `tap a day: “${boat}”`);
    await ana.getByTestId(`insight-day-${day(-2)}`).hover();
    expect((await textOf(ana, 'insight-readout')).includes('€100.00 · 2 bills'), 'hover a day: €100.00 · 2 bills');
    await ana.getByTestId('insight-list-toggle').click();
    const list = await textOf(ana, 'insight-list');
    expect(['€100.00 · 2 bills', '€140.00 · 1 bill', '€30.00 · 1 bill'].every((s) => list.includes(s)), 'the same days as a list');
    await ana.getByTestId('insight-list-toggle').click();
    expect((await ana.getByTestId('insight-readout').count()) === 1, 'and back to the chart');

    console.log('4. Her share, and the stops still to come');
    expect((await textOf(ana, 'insight-mine')) === 'Your share: €400.00 of €500.00 each · €100.00 left for you', 'her half of €800, against €500 each');
    const planned = await textOf(ana, 'insight-planned');
    // The tram; not the castle (been), not the cooking class (she said no), and the pounds aren't guessed.
    expect(
      planned === 'Stops still to come: about €15.00 each (1 stop), plus 1 stop priced in a currency nobody has paid in yet · fits in what’s left for you',
      `“${planned}”`,
    );
    await addBill('Pastéis in pounds', day(0), 1200, 'food', 'GBP', 1.2, 1000);
    await openUntil(ana, `${BASE}/trip/${tripId}/bills`, async () => (await textOf(ana, 'insight-planned')).includes('(2 stops)'), 'the pounds converted');
    // £20 at the group's own rate of 1.2: €24, plus the tram's €15.
    expect((await textOf(ana, 'insight-planned')).startsWith('Stops still to come: about €39.00 each (2 stops)'), 'after a bill in pounds, the fado night is counted at its rate');

    console.log('5. In dark mode');
    await ana.emulateMedia({ colorScheme: 'dark' });
    await ana.waitForTimeout(600);
    await shot(ana, 'spending-card-dark', 'budget-insights');
    await ana.emulateMedia({ colorScheme: 'light' });

    console.log('6. Before the trip: the budget per day, no chart yet');
    await db.query('update public.trips set starts_on = $2, ends_on = $3 where id = $1', [tripId, day(3), day(7)]);
    await openUntil(ben, `${BASE}/trip/${tripId}/bills`, async () => (await textOf(ben, 'insight-allowance')).includes('of the trip'), 'Ben’s Spending card before the trip');
    // €1,000 − €812 = €188 over five days.
    const before = await textOf(ben, 'insight-allowance');
    expect(before.includes('€37.60 a day') && before.includes('for the 5 days of the trip') && before.includes('€18.80 each'), `“${before}”`);
    expect((await ben.getByTestId('insight-chart').count()) === 0 && (await ben.getByTestId('insight-pace').count()) === 0, 'no days to chart and no pace yet');
    await shot(ben, 'spending-before', 'budget-insights');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
    csp.assertNone();
    console.log('\nBudget insights: all checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
