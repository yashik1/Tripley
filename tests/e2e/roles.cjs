/**
 * Co-organizers, handing a trip over, duplicating and archiving, end to end:
 * Ana makes Ben a co-organizer; Ben edits the trip but can't delete it; Ana
 * duplicates the trip with its plan moved to new dates; Ben archives it for
 * himself; Ana hands the trip to Ben.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/roles.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'roles-shots';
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
  await page.getByTestId('signup-password').fill('roles-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}
const inDays = (d) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana plans Kyoto; Ben joins');
    const ana = await person(browser);
    await signUp(ana, 'Ana Costa', `ana.roles.${stamp}@example.com`);
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Kyoto');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const code = /\/join\/([0-9a-f]{12})/.exec(await ana.locator('body').innerText())[1];
    const ben = await person(browser);
    await signUp(ben, 'Ben Ortiz', `ben.roles.${stamp}@example.com`);
    await ben.goto(`${BASE}/join/${code}`);
    await ben.getByTestId('join-trip').click();
    await ben.getByTestId('trip-overview').waitFor({ timeout: 20000 });
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    const benId = (await db.query(`select user_id from public.trip_members where trip_id = $1 and user_id <> $2`, [tripId, anaId])).rows[0].user_id;
    // Dates and a stop for the copy later.
    await db.query(`update public.trips set starts_on = $2, ends_on = $3 where id = $1`, [tripId, inDays(10), inDays(13)]);
    await db.query(`insert into public.itinerary_items (trip_id, day, title, starts_at, created_by) values ($1, $2, 'Fushimi Inari', '07:00', $3)`, [tripId, inDays(11), anaId]);

    console.log('2. Ana makes Ben a co-organizer');
    await ana.goto(`${BASE}/trip/${tripId}/people`);
    await ana.getByTestId('organizer-roles').waitFor({ timeout: 15000 });
    await ana.getByTestId('role-Ben Ortiz').click();
    await ana.getByText('Make member').waitFor({ timeout: 10000 });
    expect((await db.query('select role from public.trip_members where trip_id = $1 and user_id = $2', [tripId, benId])).rows[0].role === 'co_organizer', 'Ben is a co-organizer');
    expect((await ana.locator('body').innerText()).includes('Co-organizer'), 'the list says so');
    await shot(ana, 'roles');

    console.log('3. Ben edits the trip; he can leave it but not delete it');
    await ben.goto(`${BASE}/trip/${tripId}/settings`);
    await ben.getByTestId('settings-name').waitFor({ timeout: 15000 });
    // While Ben's form is open, Ana adds a day to the trip. His rename mustn't undo it.
    await db.query(`update public.trips set ends_on = $2 where id = $1`, [tripId, inDays(14)]);
    await ben.getByTestId('settings-name').fill('Kyoto & Osaka');
    await ben.getByTestId('settings-save').click();
    await ben.getByText('Saved.').waitFor({ timeout: 10000 });
    const renamed = (await db.query('select name, starts_on::text as s, ends_on::text as e from public.trips where id = $1', [tripId])).rows[0];
    expect(renamed.name === 'Kyoto & Osaka', 'his change is saved');
    expect(renamed.s === inDays(10) && renamed.e === inDays(14), `and only his change: the day Ana added stays (${renamed.s} to ${renamed.e})`);
    expect((await ben.getByTestId('trip-delete').count()) === 0 && (await ben.getByTestId('trip-leave').count()) === 1, 'no “Delete trip” for him, “Leave trip” instead');
    expect((await ben.getByTestId('organizer-roles').count()) === 0, 'and he can’t choose co-organizers');

    console.log('4. Ana duplicates the trip: the plan moves to the new dates');
    await ana.goto(`${BASE}/trip/${tripId}/settings`);
    await ana.getByTestId('trip-duplicate').click();
    await ana.getByTestId('copy-name').fill('Kyoto in spring');
    await ana.getByTestId('copy-start').fill(inDays(100));
    await ana.getByTestId('copy-save').click();
    await ana.waitForURL((u) => u.pathname.includes('/trip/') && !u.pathname.includes(tripId), { timeout: 15000 });
    const copyId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const copy = (await db.query('select name, starts_on::text as s, ends_on::text as e from public.trips where id = $1', [copyId])).rows[0];
    expect(
      copy.name === 'Kyoto in spring' && copy.s === inDays(100) && copy.e === inDays(104),
      `a new trip with the new dates (${JSON.stringify(copy)}; expected ${inDays(100)} to ${inDays(104)})`,
    );
    const stops = (await db.query('select day::text as d, title from public.itinerary_items where trip_id = $1', [copyId])).rows;
    expect(stops.length === 1 && stops[0].d === inDays(101) && stops[0].title === 'Fushimi Inari', 'the plan, moved to them');
    expect((await db.query('select count(*)::int as n from public.trip_members where trip_id = $1', [copyId])).rows[0].n === 1, 'only Ana is on the copy');

    console.log('5. Ben archives the trip for himself');
    await ben.goto(`${BASE}/trip/${tripId}/settings`);
    await ben.getByTestId('trip-archive').click();
    await ben.getByText('Show in my trips').waitFor({ timeout: 10000 });
    await ben.goto(`${BASE}/`);
    await ben.getByTestId('trips-archived').waitFor({ timeout: 15000 });
    // Section titles are shown in capitals.
    expect(/archived \(1\)/i.test(await ben.getByTestId('trips-archived').innerText()), 'it’s under Archived (1), folded away');
    expect((await ben.getByTestId('trip-card-Kyoto & Osaka').count()) === 0, 'not in his main list');
    await ben.getByTestId('trips-archived-toggle').click();
    await ben.getByTestId('trip-card-Kyoto & Osaka').waitFor({ timeout: 10000 });
    await shot(ben, 'archived');
    expect((await db.query('select archived_at from public.trip_members where trip_id = $1 and user_id = $2', [tripId, anaId])).rows[0].archived_at === null, 'Ana’s list is unchanged');

    console.log('6. Ana hands the trip to Ben');
    await ana.goto(`${BASE}/trip/${tripId}/people`);
    await ana.getByTestId('handover-Ben Ortiz').click();
    await ana.waitForFunction(() => !document.querySelector('[data-testid="organizer-roles"]'), null, { timeout: 15000 });
    const after = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    expect(after === benId, 'Ben owns the trip now');
    expect((await db.query('select role from public.trip_members where trip_id = $1 and user_id = $2', [tripId, anaId])).rows[0].role === 'co_organizer', 'Ana stays on as a co-organizer');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nRoles, duplicate and archive: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
