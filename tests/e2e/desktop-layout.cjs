/**
 * The trip on a desktop browser: every section in a sidebar (from 1024 px
 * wide), with a trip switcher and the bell; tablets and phones keep the tab
 * bar. Screenshots at 1440, 1280, 768 and 390 px.
 *
 *   BASE_URL=http://localhost:8081 node tests/e2e/desktop-layout.cjs
 */
const { chromium } = require('playwright');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'desktop-layout-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);

const ok = (m) => console.log(`  ✓ ${m}`);
function expect(cond, m) {
  if (!cond) throw new Error(`Expectation failed: ${m}`);
  ok(m);
}

(async () => {
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => errors.push(e.message));

    console.log('1. Ana has two trips');
    await page.goto(`${BASE}/sign-up`);
    await page.getByTestId('signup-name').fill('Ana Costa');
    await page.getByTestId('signup-email').fill(`ana.desktop.${stamp}@example.com`);
    await page.getByTestId('signup-password').fill('desktop-2026-ok');
    await page.getByTestId('signup-submit').click();
    await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
    const ids = [];
    for (const name of ['Lisbon', 'Kyoto']) {
      await page.goto(`${BASE}/trips/new`);
      await page.getByTestId('trip-name').fill(name);
      await page.getByTestId('create-trip').click();
      await page.getByText('Share the invite link').waitFor({ timeout: 15000 });
      ids.push(/\/trip\/([0-9a-f-]{36})/.exec(page.url())[1]);
    }
    const [lisbon, kyoto] = ids;

    console.log('2. On a desktop screen: a sidebar with every section');
    await page.goto(`${BASE}/trip/${kyoto}/overview`);
    await page.getByTestId('trip-sidebar').waitFor({ timeout: 15000 });
    const side = await page.getByTestId('trip-sidebar').innerText();
    for (const label of ['Overview', 'Plan', 'Map', 'Feed', 'Money', 'Bucket list', 'Polls', 'People', 'Bookings', 'Get ready', 'Trip Fun', 'Memories', 'Settings', 'Notifications']) {
      if (!side.includes(label)) throw new Error(`The sidebar has no "${label}": ${side}`);
    }
    ok('Overview, Plan, Map, Feed, Money, Bucket list, Polls, People, Bookings, Get ready, Trip Fun, Memories, Settings, Notifications');
    const box = await page.getByTestId('trip-sidebar').boundingBox();
    expect(box && box.x < 5 && box.height > 600, 'down the left side');
    await page.screenshot({ path: `${SHOTS}/1440-overview.png` });

    await page.getByTestId('side-polls').click();
    await page.waitForURL((u) => u.pathname.endsWith('/polls'), { timeout: 10000 });
    ok('Polls opens from the sidebar');
    await page.getByTestId('side-bookings').click();
    await page.waitForURL((u) => u.pathname.endsWith('/bookings'), { timeout: 10000 });
    ok('so do Bookings');

    console.log('3. The trip switcher');
    await page.goto(`${BASE}/trip/${kyoto}/plan`);
    await page.getByTestId('side-switch').click();
    await page.getByTestId('side-trips').getByText('Lisbon').click();
    await page.waitForURL((u) => u.pathname.includes(lisbon), { timeout: 10000 });
    ok('switches to Lisbon');

    console.log('4. Narrower screens');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/trip/${lisbon}/plan`);
    await page.getByTestId('trip-sidebar').waitFor({ timeout: 15000 });
    await page.screenshot({ path: `${SHOTS}/1280-plan.png` });
    ok('1280: still the sidebar');
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1024 });
      await page.goto(`${BASE}/trip/${lisbon}/overview`);
      await page.getByTestId('trip-overview').waitFor({ timeout: 15000 });
      expect((await page.getByTestId('trip-sidebar').count()) === 0, `${width}: the tab bar instead`);
      await page.getByRole('tab', { name: /Plan/ }).first().waitFor({ timeout: 10000 }).catch(async () => {
        await page.getByText('Plan', { exact: true }).first().waitFor({ timeout: 5000 });
      });
      await page.screenshot({ path: `${SHOTS}/${width}-overview.png` });
    }

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nDesktop layout: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
