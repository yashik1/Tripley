/**
 * Flights, end to end: the weather at the departure and arrival airports
 * (MET Norway, answered here with a fixed forecast) and "Track live"
 * (Flightradar24, answered here too), on the Bookings tab.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied (the web server serves /airports.json), and DATABASE_URL.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=... node tests/e2e/flight-extras.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'flight-extras-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);

const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// The same light rain and strong wind every hour for three days, so the
// checks hold whatever the airports' clocks say.
function forecast() {
  const start = Date.parse(`${day(0)}T00:00:00Z`);
  return {
    properties: {
      timeseries: Array.from({ length: 72 }, (_, h) => ({
        time: new Date(start + h * 3_600_000).toISOString().replace('.000', ''),
        data: { instant: { details: { air_temperature: 16.6, wind_speed: 16.2 } }, next_1_hours: { summary: { symbol_code: 'lightrain' }, details: { precipitation_amount: 0.4 } } },
      })),
    },
  };
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  const errors = [];
  const asked = [];
  try {
    console.log('1. Ana flies Lisbon → Porto tomorrow, and has a flight with no airports');
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    await ctx.route('https://api.met.no/**', async (route) => {
      asked.push(route.request().url());
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(forecast()) });
    });
    for (const host of ['https://www.flightradar24.com/**', 'https://www.flightaware.com/**']) {
      await ctx.route(host, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stand-in</title>' }));
    }
    const ana = await ctx.newPage();
    ana.on('pageerror', (e) => errors.push(e.message));
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.flights.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('flights-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Porto weekend');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const anaId = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;
    await db.query(
      `insert into public.trip_bookings (trip_id, kind, title, reference, start_day, start_time, end_day, end_time, from_place, to_place, created_by)
       values ($1, 'flight', 'TP1350 Lisbon → Porto', 'ABC123', $2, '08:05', $2, '09:10', 'Lisbon (LIS)', 'Porto (OPO)', $3),
              ($1, 'flight', 'Mystery flight', null, $2, '15:00', null, null, 'Somewhere nice', null, $3)`,
      [tripId, day(1), anaId],
    );
    ok('two flights');

    console.log('2. Bookings: the weather at both airports, at the flight’s times');
    await ana.goto(`${BASE}/trip/${tripId}/bookings`);
    await ana.getByTestId('flight-weather-LIS').waitFor({ timeout: 20000 });
    const lis = await ana.getByTestId('flight-weather-LIS').innerText();
    const opo = await ana.getByTestId('flight-weather-OPO').innerText();
    expect(lis.includes('Lisbon (LIS) at 08:05') && lis.includes('17°') && lis.includes('light rain') && lis.includes('wind 16 m/s'), `departure: ${lis}`);
    expect(opo.includes('Porto (OPO) at 09:10') && opo.includes('light rain'), `arrival: ${opo}`);
    const tp = ana.getByTestId('flight-extras-TP1350 Lisbon → Porto');
    expect((await tp.innerText()).includes('Strong wind: weather like this can delay flights'), 'a note that the wind can delay flights');
    expect((await tp.innerText()).includes('Weather data from MET Norway'), 'credited to MET Norway');
    const forecasts = asked.filter((u) => u.includes('/locationforecast/'));
    expect(
      forecasts.some((u) => u.endsWith('compact?lat=38.78&lon=-9.14')) && forecasts.some((u) => u.endsWith('compact?lat=41.25&lon=-8.68')),
      'only the airports’ rounded map points were sent',
    );
    await ana.screenshot({ path: `${SHOTS}/01-flight-weather.png`, fullPage: true });

    console.log('3. Track live');
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), ana.getByTestId('flight-track-TP1350 Lisbon → Porto').click()]);
    await tab.waitForLoadState();
    expect(tab.url() === 'https://www.flightradar24.com/data/flights/tp1350', `opens Flightradar24 (${tab.url()})`);
    await tab.close();

    console.log('4. A flight with no airport codes says how to get the weather');
    const mystery = ana.getByTestId('flight-extras-Mystery flight');
    await mystery.getByTestId('flight-weather-hint').waitFor({ timeout: 15000 });
    ok('“Add the airport codes (like LIS) to From and To”');
    expect((await mystery.getByTestId('flight-track-Mystery flight').count()) === 0, 'and no Track live without a flight number');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nFlight weather and tracking: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
