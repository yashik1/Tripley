/**
 * Feedback and the admin page, end to end: Ana sends feedback with a
 * screenshot from her profile; she can't open the admin page. Ben is made an
 * admin (in SQL, as the README says), finds the admin page in his profile,
 * sees the payments milestone and Ana's message, and opens her screenshot.
 *
 * Needs the web app built with EXPO_PUBLIC_AUTH_METHODS=password,guest against
 * a local Supabase with every migration applied, and DATABASE_URL for it.
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node tests/e2e/feedback.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'feedback-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now().toString(36);
const MESSAGE = `The map took a while to load (${stamp})`;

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
  await page.getByTestId('signup-password').fill('feedback-2026-ok');
  await page.getByTestId('signup-submit').click();
  await page.getByTestId('home-profile').waitFor({ timeout: 20000 });
}

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the local database.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana sends feedback with a screenshot from her profile');
    const ana = await person(browser);
    const anaEmail = `ana.feedback.${stamp}@example.com`;
    await signUp(ana, 'Ana Costa', anaEmail);
    await ana.goto(`${BASE}/profile`);
    expect((await ana.getByTestId('profile-admin').count()) === 0, 'no admin link for Ana');
    await ana.getByTestId('profile-feedback').click();
    await ana.getByTestId('feedback-message').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('feedback-context').innerText()).includes('Nothing about your trips, bills or location'), 'it says what goes with the message');
    await ana.getByTestId('feedback-message').fill(MESSAGE);
    const chooser = ana.waitForEvent('filechooser');
    await ana.getByTestId('feedback-shot').click();
    await (await chooser).setFiles('assets/images/icon.png');
    await ana.getByTestId('feedback-shot-remove').waitFor({ timeout: 15000 });
    await shot(ana, 'feedback-form');
    await ana.getByTestId('feedback-send').click();
    await ana.getByTestId('feedback-sent').waitFor({ timeout: 20000 });
    ok('sent, with a thank-you');
    const { rows } = await db.query(
      `select f.message, f.screen, f.platform, f.app_version, f.screenshot_path, u.id::text as uid
       from public.feedback f join auth.users u on u.id = f.user_id where u.email = $1`,
      [anaEmail],
    );
    expect(rows.length === 1 && rows[0].message === MESSAGE, 'the message is saved once');
    expect(rows[0].screen === '/profile' && rows[0].platform === 'web' && /^\d+\.\d+\.\d+$/.test(rows[0].app_version), 'with the screen, platform and app version');
    expect(rows[0].screenshot_path?.startsWith(`${rows[0].uid}/`), 'the screenshot is in her own folder');
    const files = await db.query(`select 1 from storage.objects where bucket_id = 'feedback' and name = $1`, [rows[0].screenshot_path]);
    expect(files.rowCount === 1, 'and stored in the private feedback bucket');
    await shot(ana, 'feedback-sent');

    await ana.goto(`${BASE}/admin`);
    await ana.getByText('Only for the Tripley team').waitFor({ timeout: 15000 });
    expect((await ana.getByTestId('admin-milestone').count()) === 0, 'the admin page shows Ana nothing');

    console.log('2. Ben, an admin, reads it next to the milestone');
    const ben = await person(browser);
    const benEmail = `ben.feedback.${stamp}@example.com`;
    await signUp(ben, 'Ben Ortiz', benEmail);
    await db.query('insert into public.app_admins (user_id) select id from auth.users where email = $1', [benEmail]);
    await ben.goto(`${BASE}/profile`);
    await ben.getByTestId('profile-admin').click();
    await ben.getByTestId('admin-milestone').waitFor({ timeout: 15000 });
    expect(/^\d+ of 50 groups on a real trip$/.test((await ben.getByTestId('admin-milestone').innerText()).trim()), 'the milestone counter');
    expect(Number(await ben.getByTestId('admin-feedback-week').innerText()) >= 1, 'feedback this week counted');
    const card = ben.locator('[data-testid^="feedback-"]').filter({ hasText: MESSAGE });
    await card.waitFor({ timeout: 15000 });
    expect((await card.innerText()).includes('Ana Costa') && (await card.innerText()).includes('Web · '), 'Ana’s message, her name and where it came from');
    await card.getByText('Show the screenshot').click();
    await card.locator('img').first().waitFor({ timeout: 15000 });
    ok('the screenshot opens');
    await shot(ben, 'admin');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nFeedback: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
