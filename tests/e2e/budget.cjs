/**
 * Trip budget, end to end: Ana (organizer) sets a budget on the bills tab.
 * Bills get a category, guessed from their name or picked, and the card shows
 * spent against the budget, per person and by category. Ben sees it but can't
 * change it. Going past the budget says so.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/budget.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'budget-shots';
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
async function person(browser) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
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
/** An equal split between everyone, paid by whoever adds it. */
async function addBill(page, tripId, title, total, category) {
  await page.goto(`${BASE}/trip/${tripId}/bill/new`);
  await page.getByTestId('bill-title').fill(title);
  if (category) await page.getByTestId(`bill-category-${category}`).click();
  await page.getByText('Split equally', { exact: true }).click();
  await page.getByTestId('equal-total').fill(String(total));
  await page.getByTestId('save-bill').click();
  await page.waitForURL((u) => !u.toString().includes('/bill/new'), { timeout: 15000 });
}
const text = async (page, id) => (await page.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim();

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana starts a trip; Ben joins');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.budget.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon on a budget');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.budget.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });

    console.log('2. Ana sets a budget of 1000');
    await ana.goto(`${BASE}/trip/${tripId}/bills`);
    await ana.getByTestId('budget-edit').click();
    await ana.getByTestId('budget-input').fill('1000');
    await ana.getByTestId('budget-save').click();
    await ana.getByTestId('budget-progress').waitFor({ timeout: 15000 });
    expect((await text(ana, 'budget-progress')).includes('0%'), 'the budget is set, nothing spent yet');
    expect((await db.query('select budget_minor from public.trips where id = $1', [tripId])).rows[0].budget_minor === '100000', 'saved as 1000.00');

    console.log('3. Bills with categories: guessed from the name, or picked');
    await addBill(ana, tripId, 'Hotel Avenida, 3 nights', 600);
    await addBill(ana, tripId, 'Majestic', 90, 'food');
    const cats = (await db.query('select title, category from public.bills where trip_id = $1 order by title', [tripId])).rows;
    expect(JSON.stringify(cats) === JSON.stringify([{ title: 'Hotel Avenida, 3 nights', category: 'stay' }, { title: 'Majestic', category: 'food' }]), 'the hotel is a stay (guessed); Majestic is food (picked)');
    await ana.goto(`${BASE}/trip/${tripId}/bills`);
    await ana.getByTestId('budget-category-stay').waitFor({ timeout: 15000 });
    expect((await text(ana, 'budget-progress')).includes('69%'), `690 of 1000 spent: ${await text(ana, 'budget-progress')}`);
    expect((await text(ana, 'budget-per-person')).includes('2 people'), `a budget per person: ${await text(ana, 'budget-per-person')}`);
    expect((await text(ana, 'budget-category-stay')).includes('87%') && (await text(ana, 'budget-category-food')).includes('13%'), 'what it went on, by category');
    await shot(ana, 'budget');

    console.log('4. Ben sees the budget but can’t change it');
    await ben.goto(`${BASE}/trip/${tripId}/bills`);
    await ben.getByTestId('budget-progress').waitFor({ timeout: 15000 });
    expect((await ben.getByTestId('budget-edit').count()) === 0, 'no "Change" for Ben');

    console.log('5. Past the budget, it says so');
    await addBill(ben, tripId, 'Taxi to Sintra', 400);
    await ana.goto(`${BASE}/trip/${tripId}/bills`);
    await ana.getByText('Over budget').waitFor({ timeout: 15000 });
    expect((await text(ana, 'budget-progress')).includes('109%'), 'over: 1090 of 1000');
    expect((await db.query(`select category from public.bills where trip_id = $1 and title = 'Taxi to Sintra'`, [tripId])).rows[0].category === 'transport', 'the taxi counts as getting around');
    await shot(ana, 'over-budget');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nBudget: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
