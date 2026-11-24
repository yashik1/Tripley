/**
 * When something can't load, the page says so and offers "Try again" (which
 * works once the network is back); offline, the trip shows when its saved
 * copy is from; keyboard users see where they are.
 *
 * Needs the web app built against a local Supabase with every migration
 * applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/load-errors.cjs
 */
const { chromium } = require('playwright');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'load-errors-shots';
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

(async () => {
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const ana = await ctx.newPage();
    ana.on('dialog', (d) => d.accept());

    console.log('1. Keyboard users see where they are');
    await ana.goto(`${BASE}/sign-in`);
    // The screen renders after the session check: wait for it before using the keyboard.
    await ana.getByTestId('login-email').waitFor({ timeout: 20000 });
    let ring = 'nothing focused';
    for (let i = 0; i < 6; i += 1) {
      await ana.keyboard.press('Tab');
      ring = await ana.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return 'nothing focused';
        const s = getComputedStyle(el);
        return `${s.outlineStyle} ${s.outlineWidth} on <${el.tagName.toLowerCase()}>`;
      });
      if (ring !== 'nothing focused') break;
    }
    expect(/^(solid|auto|dashed|dotted|double)\b/.test(ring) && !/^\S+ 0px/.test(ring), `a visible focus ring (${ring})`);

    console.log('2. Ana plans Lisbon');
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.errors.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('errors-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Lisbon, offline edition');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];

    // (Pages the overview hasn't loaded yet: with a saved copy, the saved copy shows instead.)
    console.log('3. The bills can’t load: a banner with Try again; the tab still works');
    const block = (r) => r.abort('failed');
    // First: the kitty page (step 4) loads the bills too, and a saved copy is shown instead of an error.
    await ctx.route('**/rest/v1/bills*', block);
    await ana.goto(`${BASE}/trip/${tripId}/bills`);
    await ana.getByText("Couldn't load the bills").waitFor({ timeout: 30000 });
    expect((await ana.getByTestId('add-bill').count()) === 1, '"Couldn\'t load the bills", and "Add a bill" still there');
    await shot(ana, 'bills-error');
    await ctx.unroute('**/rest/v1/bills*', block);
    await ana.getByTestId('load-retry').first().click();
    await ana.waitForFunction(() => !document.body.innerText.includes("Couldn't load the bills"), null, { timeout: 15000 });
    ok('after Try again, the bills load');

    console.log('4. The kitty can’t load: the page says so; Try again works');
    await ctx.route('**/rest/v1/trip_kitties*', block);
    await ana.goto(`${BASE}/trip/${tripId}/kitty`);
    await ana.getByTestId('load-error').waitFor({ timeout: 30000 });
    expect((await ana.getByTestId('load-error').innerText()).includes("Couldn't load the kitty"), '"Couldn\'t load the kitty"');
    await shot(ana, 'kitty-error');
    await ctx.unroute('**/rest/v1/trip_kitties*', block);
    await ana.getByTestId('load-retry').click();
    await ana.getByTestId('start-kitty').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('load-error').count()) === 0, 'after Try again, the kitty page shows');

    console.log('5. Offline: the trip says when its saved copy is from');
    await ana.goto(`${BASE}/trip/${tripId}/overview`);
    await ana.getByTestId('trip-overview').waitFor({ timeout: 15000 });
    await ctx.setOffline(true);
    await ana.getByTestId('offline-note').waitFor({ timeout: 10000 });
    const note = await ana.getByTestId('offline-note').innerText();
    expect(/Offline · last updated \d{2}:\d{2}/.test(note), `"${note.split('.')[0]}"`);
    await shot(ana, 'offline-note');
    await ctx.setOffline(false);
    await ana.getByTestId('offline-note').waitFor({ state: 'detached', timeout: 10000 });
    ok('back online, the note goes');

    csp.assertNone();
    console.log('\nLoad errors: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
