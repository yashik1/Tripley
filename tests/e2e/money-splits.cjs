/**
 * More ways to split and pay, end to end: Ana, Ben and Cleo split groceries by
 * percentage, a villa by shares (Ana counts as 2), and a dinner that Ana and
 * Ben paid together. Balances then settle everyone in the fewest payments, the
 * money exports to a spreadsheet, and the history shows who did what.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/money-splits.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'money-splits-shots';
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
  await page.getByTestId('signup-password').fill('splits-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}
const shares = async (db, tripId, title) =>
  (
    await db.query(
      `select p.display_name as who, s.amount_minor::int as amount, s.input::int as input, b.split_mode as mode
       from public.bill_shares s join public.bills b on b.id = s.bill_id join public.profiles p on p.id = s.user_id
       where b.trip_id = $1 and b.title = $2 order by p.display_name`,
      [tripId, title],
    )
  ).rows;

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana starts a trip; Ben and Cleo join');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.splits.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Algarve villa');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    for (const [name, who] of [['Ben Ortiz', 'ben'], ['Cleo Park', 'cleo']]) {
      const p = await person(browser);
      await signUp(p, name, `${who}.splits.${stamp}@example.com`);
      await p.goto(`${BASE}/join/${code}`);
      await p.getByTestId('join-trip').click();
      await p.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    }

    console.log('2. Groceries by percentage: 50 / 30 / 20');
    await ana.goto(`${BASE}/trip/${tripId}/bill/new`);
    await ana.getByTestId('bill-title').fill('Groceries');
    await ana.getByText('Other ways', { exact: true }).click();
    await ana.getByTestId('split-percent').click();
    await ana.getByTestId('custom-total').fill('100');
    await ana.getByTestId('split-input-Ana Costa').fill('50');
    await ana.getByTestId('split-input-Ben Ortiz').fill('30');
    await ana.getByText('20% still to assign').waitFor({ timeout: 10000 });
    ok('"20% still to assign" until it adds up');
    await ana.getByTestId('split-input-Cleo Park').fill('20');
    await shot(ana, 'percent');
    await ana.getByTestId('save-bill').click();
    await ana.waitForURL((u) => !u.toString().includes('/bill/new'), { timeout: 15000 });
    const groceries = await shares(db, tripId, 'Groceries');
    expect(
      JSON.stringify(groceries.map((s) => [s.who, s.amount, s.input])) === JSON.stringify([['Ana Costa', 5000, 5000], ['Ben Ortiz', 3000, 3000], ['Cleo Park', 2000, 2000]]) && groceries[0].mode === 'percent',
      'saved as 50 / 30 / 20, with the percentages kept for editing',
    );

    console.log('3. The villa by shares: Ana counts as 2, Ben as 1');
    await ana.goto(`${BASE}/trip/${tripId}/bill/new`);
    await ana.getByTestId('bill-title').fill('Villa');
    await ana.getByText('Other ways', { exact: true }).click();
    await ana.getByTestId('split-shares').click();
    await ana.getByTestId('custom-total').fill('300');
    await ana.getByTestId('split-input-Ana Costa').fill('2');
    await ana.getByTestId('split-input-Ben Ortiz').fill('1');
    await ana.getByTestId('save-bill').click();
    await ana.waitForURL((u) => !u.toString().includes('/bill/new'), { timeout: 15000 });
    const villa = await shares(db, tripId, 'Villa');
    expect(JSON.stringify(villa.map((s) => [s.who, s.amount, s.input])) === JSON.stringify([['Ana Costa', 20000, 2], ['Ben Ortiz', 10000, 1]]), '200 and 100 (Cleo wasn’t there)');

    console.log('4. Dinner paid by Ana and Ben together, split equally');
    await ana.goto(`${BASE}/trip/${tripId}/bill/new`);
    await ana.getByTestId('bill-title').fill('Dinner');
    await ana.getByText('Split equally', { exact: true }).click();
    await ana.getByTestId('equal-total').fill('90');
    await ana.getByTestId('paid-several').click();
    await ana.getByTestId('paid-amount-Ana Costa').fill('30');
    await ana.getByTestId('paid-amount-Ben Ortiz').fill('50');
    expect((await ana.getByTestId('payers-left').innerText()).includes('still to account for'), 'says what’s still to account for');
    await ana.getByTestId('paid-amount-Ben Ortiz').fill('60');
    expect((await ana.getByTestId('payers-left').innerText()).includes('Adds up to the total'), '✓ adds up to the total');
    await shot(ana, 'several-payers');
    await ana.getByTestId('save-bill').click();
    await ana.waitForURL((u) => !u.toString().includes('/bill/new'), { timeout: 15000 });
    const payers = (
      await db.query(
        `select p.display_name as who, bp.amount_minor::int as amount from public.bill_payers bp join public.bills b on b.id = bp.bill_id join public.profiles p on p.id = bp.user_id where b.trip_id = $1 order by p.display_name`,
        [tripId],
      )
    ).rows;
    expect(JSON.stringify(payers) === JSON.stringify([{ who: 'Ana Costa', amount: 3000 }, { who: 'Ben Ortiz', amount: 6000 }]), 'who paid what is saved');
    const dinner = (await db.query(`select id from public.bills where trip_id = $1 and title = 'Dinner'`, [tripId])).rows[0].id;
    await ana.goto(`${BASE}/trip/${tripId}/bill/${dinner}`);
    await ana.getByText(/Paid by .*Ben Ortiz/).waitFor({ timeout: 15000 });
    ok('the bill shows both payers');

    console.log('5. Balances: everyone square in the fewest payments');
    // Ana +150 (paid 430, had 280), Ben −100, Cleo −50: two payments, where person to person needs three.
    await ana.goto(`${BASE}/trip/${tripId}/balances`);
    await ana.getByTestId('settle-plan').waitFor({ timeout: 15000 });
    const plan = (await ana.getByTestId('settle-plan').innerText()).replace(/\s+/g, ' ');
    expect((await ana.getByText('Fewest payments (2)').count()) === 1, 'two payments');
    expect(/Ben Ortiz pays you \$?100\.00/.test(plan) && /Cleo Park pays you \$?50\.00/.test(plan), `Ben pays Ana 100, Cleo pays Ana 50 (${plan})`);
    await shot(ana, 'fewest-payments');
    await ana.getByText('Person to person', { exact: true }).click();
    await ana.getByText('Owed to you').waitFor({ timeout: 10000 });
    ok('person to person is still there');

    console.log('6. Export to a spreadsheet');
    const [download] = await Promise.all([ana.waitForEvent('download', { timeout: 15000 }), ana.getByTestId('export-csv').click()]);
    expect(/^Algarve villa \d{4}-\d{2}-\d{2}\.csv$/.test(download.suggestedFilename()), `named after the trip (${download.suggestedFilename()})`);
    const csv = fs.readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '');
    const lines = csv.split('\r\n');
    fs.writeFileSync(`${SHOTS}/export.csv`, csv);
    expect(lines.includes('Bills') && lines.includes('Payments') && lines.includes('Balances'), 'bills, payments and balances');
    expect(lines.some((l) => /^Date,Title,Category,Paid by,Split,Currency,Amount,Amount \(USD\),Ana Costa \(USD\),Ben Ortiz \(USD\),Cleo Park \(USD\)$/.test(l)), 'a column for each person, by real name');
    expect(lines.some((l) => /,Groceries,.*,percent,USD,100\.00,100\.00,50\.00,30\.00,20\.00$/.test(l)), 'groceries by percentage');
    expect(lines.some((l) => /,Dinner,[^,]*,"?Ben Ortiz 60\.00; Ana Costa 30\.00"?,equal,/.test(l)), `dinner with both payers (${lines.find((l) => l.includes(',Dinner,'))})`);
    expect(lines.includes('Ana Costa,430.00,280.00,150.00'), 'Ana paid 430, had 280, is owed 150');

    console.log('7. History: the bill and the activity log');
    await ana.goto(`${BASE}/trip/${tripId}/bill/${dinner}`);
    await ana.getByTestId('bill-history').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('bill-history').innerText()).includes('You added “Dinner”'), 'the bill says who added it');
    await ana.goto(`${BASE}/trip/${tripId}/activity`);
    await ana.getByTestId('activity-log').waitFor({ timeout: 15000 });
    const log = await ana.getByTestId('activity-log').innerText();
    expect(['You added “Groceries”', 'You added “Villa”', 'Ben Ortiz joined the trip', 'Cleo Park joined the trip'].every((x) => log.includes(x)), 'the activity log lists bills and who joined');
    await shot(ana, 'activity-log');
    expect((await db.query(`select count(*)::int as n from public.trip_audit where trip_id = $1`, [tripId])).rows[0].n >= 6, 'kept in the database');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nMoney splits: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
