/**
 * "Add to calendar", end to end: Ana gets her calendar link in Profile; the web
 * server answers it with her trip, its plan stop and its booking as a
 * calendar; one trip on its own works too; replacing the link stops the old
 * one. The plan screen offers "Add this trip to my calendar".
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, served with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY,
 * and DATABASE_URL for the database.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/calendar.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'calendar-shots';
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

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana plans Lisbon: dates, a stop and a flight');
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const ana = await ctx.newPage();
    ana.on('dialog', (d) => d.accept());
    ana.on('pageerror', (e) => errors.push(e.message));
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.cal.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('calendar-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon, Calendar edition');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const owner = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    await db.query(`update public.trips set starts_on = '2027-03-01', ends_on = '2027-03-04' where id = $1`, [tripId]);
    await db.query(`insert into public.itinerary_items (trip_id, day, title, starts_at, ends_at, place_name, created_by) values ($1, '2027-03-02', 'Oceanário', '10:00', '12:00', 'Oceanário de Lisboa', $2)`, [tripId, owner]);
    await db.query(`insert into public.trip_bookings (trip_id, kind, title, reference, start_day, start_time, created_by) values ($1, 'flight', 'TP1350', 'ABC123', '2027-03-01', '08:05', $2)`, [tripId, owner]);

    console.log('2. Profile → Get my calendar link');
    await ana.goto(`${BASE}/profile`);
    await ana.getByTestId('calendar-open').click();
    await ana.getByTestId('calendar-url').waitFor({ timeout: 15000 });
    const shown = (await ana.getByTestId('calendar-url').innerText()).trim();
    const token = /\/cal\/([0-9a-f]{64})\.ics$/.exec(shown)?.[1];
    expect(!!token, `a private link: ${shown.replace(/[0-9a-f]{64}/, '…')}`);
    expect((await ana.getByTestId('calendar-google').count()) === 1 && (await ana.getByTestId('calendar-webcal').count()) === 1, 'buttons for Google Calendar, and Apple Calendar or Outlook');
    await shot(ana, 'calendar-card');

    console.log('3. The link answers a calendar');
    const res = await ana.request.get(`${BASE}/cal/${token}.ics`);
    const ics = (await res.text()).replace(/\r\n /g, '');
    expect(res.status() === 200 && res.headers()['content-type'].startsWith('text/calendar'), 'served as a calendar');
    expect(ics.startsWith('BEGIN:VCALENDAR') && (ics.match(/BEGIN:VEVENT/g) || []).length === 3, 'the trip, the stop and the flight');
    expect(ics.includes('SUMMARY:Oceanário') && ics.includes('DTSTART:20270302T100000') && ics.includes('LOCATION:Oceanário de Lisboa'), 'the stop at 10:00 at the aquarium');
    expect(ics.includes('DTSTART;VALUE=DATE:20270301') && ics.includes('DTEND;VALUE=DATE:20270305'), 'the trip, all day, 1–4 March');
    expect(ics.includes('Booking code: ABC123'), 'the flight with its booking code');
    expect(res.headers()['x-robots-tag'] === 'noindex', 'kept out of search engines');

    const one = (await (await ana.request.get(`${BASE}/cal/${token}.ics?trip=${tripId}`)).text()).replace(/\r\n /g, '');
    // Commas in calendar text are escaped ("\,").
    expect(one.includes('X-WR-CALNAME:Lisbon\\, Calendar edition'), 'one trip on its own, named after it');

    console.log('4. The plan screen offers this trip');
    await ana.goto(`${BASE}/trip/${tripId}/plan`);
    await ana.getByTestId('trip-calendar').click();
    await ana.getByTestId('trip-calendar-card').getByTestId('calendar-google').waitFor({ timeout: 15000 });
    ok('"Add this trip to my calendar" shows the buttons');

    console.log('5. Replacing the link stops the old one');
    await ana.goto(`${BASE}/profile`);
    await ana.getByTestId('calendar-open').click();
    await ana.getByTestId('calendar-reset').click();
    await ana.waitForFunction((old) => !document.querySelector('[data-testid="calendar-url"]')?.textContent?.includes(old), token, { timeout: 15000 });
    const fresh = /\/cal\/([0-9a-f]{64})\.ics/.exec(await ana.getByTestId('calendar-url').innerText())[1];
    expect(fresh !== token, 'a new link');
    expect(!(await (await ana.request.get(`${BASE}/cal/${token}.ics`)).text()).includes('BEGIN:VEVENT'), 'the old link shows nothing any more');
    expect((await (await ana.request.get(`${BASE}/cal/${fresh}.ics`)).text()).includes('SUMMARY:Oceanário'), 'the new one works');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nCalendar: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
