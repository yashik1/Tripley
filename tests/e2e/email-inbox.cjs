/**
 * "Forward booking emails", end to end in the app: Ana's bookings screen
 * shows her private address for the trip (the build's inbound address with
 * "+<token>"); "New address" replaces it. A booking the email-booking
 * function saved is a draft: "Read from your email", only for her; she
 * reviews and saves it (the notification opens the review), then
 * taps "Share with the group". The notification opens the bookings screen.
 * (The function itself is unit tested; here what it does with an email
 * stands in: the PDF uploaded with the service key, then save_email_booking.)
 * The PDF becomes her private document and opens for her.
 *
 * Needs the web app built with EXPO_PUBLIC_INBOUND_ADDRESS=bookings@inbound.example.com
 * against a local Supabase with every migration applied, DATABASE_URL for it,
 * and SUPABASE_URL with SERVICE_ROLE_KEY (from `supabase status`).
 *
 *   BASE_URL=http://localhost:8081 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
 *   SUPABASE_URL=http://127.0.0.1:54321 SERVICE_ROLE_KEY=... node tests/e2e/email-inbox.cjs
 */
const { chromium } = require('playwright');
const { Client } = require('pg');
const { watchCsp } = require('./csp-watch.cjs');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:8081';
const SHOTS = process.env.SHOTS || 'email-inbox-shots';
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
  if (!process.env.SUPABASE_URL || !process.env.SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SERVICE_ROLE_KEY (supabase status).');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const csp = watchCsp(browser);
  try {
    console.log('1. Ana plans Porto');
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const ana = await ctx.newPage();
    ana.on('dialog', (d) => d.accept());
    ana.on('pageerror', (e) => errors.push(e.message));
    await ana.goto(`${BASE}/sign-up`);
    await ana.getByTestId('signup-name').fill('Ana Costa');
    await ana.getByTestId('signup-email').fill(`ana.inbox.${stamp}@example.com`);
    await ana.getByTestId('signup-password').fill('inbox-2026-ok');
    await ana.getByTestId('signup-submit').click();
    await ana.getByTestId('home-profile').waitFor({ timeout: 20000 });
    await ana.goto(`${BASE}/trips/new`);
    await ana.getByTestId('trip-name').fill('Porto by email');
    await ana.getByTestId('create-trip').click();
    await ana.getByText('Share the invite link').waitFor({ timeout: 15000 });
    const tripId = /\/trip\/([0-9a-f-]{36})/.exec(ana.url())[1];
    const owner = (await db.query('select organizer_id from public.trips where id = $1', [tripId])).rows[0].organizer_id;

    console.log('2. Bookings → Forward booking emails → her address');
    await ana.goto(`${BASE}/trip/${tripId}/bookings`);
    await ana.getByTestId('inbox-open').click();
    await ana.getByTestId('inbox-address').waitFor({ timeout: 15000 });
    const address = (await ana.getByTestId('inbox-address').innerText()).trim();
    const token = /^bookings\+([0-9a-f]{24})@inbound\.example\.com$/.exec(address)?.[1];
    expect(!!token, `the inbound address with her own token: bookings+…@inbound.example.com`);
    const stored = (await db.query('select token from public.trip_inboxes where trip_id = $1 and user_id = $2', [tripId, owner])).rows[0]?.token;
    expect(stored === token, 'the token is hers, for this trip');
    await shot(ana, 'address');

    console.log('3. "New address" replaces it');
    await ana.getByTestId('inbox-reset').click();
    await ana.waitForFunction((old) => !document.querySelector('[data-testid="inbox-address"]')?.textContent?.includes(old), token, { timeout: 15000 });
    const fresh = (await db.query('select token from public.trip_inboxes where trip_id = $1 and user_id = $2', [tripId, owner])).rows[0].token;
    expect(fresh !== token && (await ana.getByTestId('inbox-address').innerText()).includes(fresh), 'a new address, and the old one is gone');

    console.log('4. A forwarded confirmation with its PDF arrives (as the function saves it)');
    const booking = { kind: 'train', title: 'Alfa Pendular Lisbon → Porto', provider: 'CP', reference: 'CP7781', start_day: '2027-03-01', start_time: '09:09', end_day: '2027-03-01', end_time: '11:58', from_place: 'Lisboa Santa Apolónia', to_place: 'Porto Campanhã', address: null, notes: 'Coach 4, seat 51\nTravellers: ANA COSTA' };
    const pdfPath = `${tripId}/email-${crypto.randomUUID()}.pdf`;
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    const up = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/trip-docs/${pdfPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`, apikey: process.env.SERVICE_ROLE_KEY, 'Content-Type': 'application/pdf' },
      body: pdf,
    });
    expect(up.ok, `the PDF is uploaded with the service key (${up.status})`);
    const saved = (await db.query('select public.save_email_booking($1, $2, $3::jsonb, $4, $5, $6) as r', [owner, tripId, JSON.stringify(booking), pdfPath, 'CP e-ticket.pdf', pdf.length])).rows[0].r;
    expect(saved.document === true, 'the PDF became the booking’s document');
    const doc = (await db.query('select private, uploaded_by from public.trip_documents where path = $1', [pdfPath])).rows[0];
    expect(doc.private === true && doc.uploaded_by === owner, 'a private document, hers');
    await ana.goto(`${BASE}/trip/${tripId}/bookings`);
    await ana.getByTestId(`booking-from-email-${booking.title}`).waitFor({ timeout: 15000 });
    const card = await ana.getByTestId(`booking-${booking.title}`).innerText();
    expect(card.includes('CP7781') && card.includes('Only you can see this'), 'the booking, with its code, only for her');
    expect(card.includes('CP e-ticket.pdf'), 'with the PDF attached');
    await ana.evaluate(() => {
      window.__opened = [];
      window.open = (url) => {
        window.__opened.push(String(url));
        return null;
      };
    });
    await ana.getByTestId('doc-open-CP e-ticket.pdf').click();
    await ana.waitForFunction(() => window.__opened.length === 1, null, { timeout: 10000 });
    const opened = await ana.evaluate(() => window.__opened[0]);
    expect(opened.includes('/storage/v1/object/sign/trip-docs/'), 'the PDF opens for her (a short-lived private link)');
    await shot(ana, 'from-email');

    expect((await ana.getByTestId(`booking-share-${booking.title}`).count()) === 0, 'no "Share" before it is checked');

    console.log('5. The notification opens the review; she checks it and saves');
    await ana.goto(`${BASE}/notifications`);
    await ana.getByText(`Read from your email: "${booking.title}"`, { exact: false }).click();
    await ana.waitForURL((u) => u.pathname.endsWith(`/trip/${tripId}/booking/new`) && u.searchParams.get('bookingId'), { timeout: 15000 });
    // Exact: the notifications list (still mounted, hidden, behind this screen) also has the phrase.
    await ana.getByText('Read from your email', { exact: true }).waitFor({ timeout: 15000 });
    ok('tapping it opens the booking to check');
    await shot(ana, 'review');
    await ana.getByTestId('booking-save').click();
    await ana.waitForURL((u) => u.pathname.endsWith(`/trip/${tripId}/bookings`), { timeout: 15000 });
    await ana.getByTestId(`booking-checked-${booking.title}`).waitFor({ timeout: 15000 });
    expect((await db.query('select needs_review, private from public.trip_bookings where trip_id = $1 and title = $2', [tripId, booking.title])).rows[0].needs_review === false, 'checked, still only hers');

    console.log('6. Share with the group');
    await ana.getByTestId(`booking-share-${booking.title}`).click();
    await ana.waitForFunction((title) => !document.querySelector(`[data-testid="booking-checked-${title}"]`), booking.title, { timeout: 15000 });
    const row = (await db.query('select private, source from public.trip_bookings where trip_id = $1 and title = $2', [tripId, booking.title])).rows[0];
    expect(row.private === false && row.source === 'email', 'shared with everyone on the trip');
    expect((await db.query('select private from public.trip_documents where path = $1', [pdfPath])).rows[0].private === false, 'and its PDF too');

    expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
    csp.assertNone();
    console.log('\nForward booking emails: all checks passed.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await db.end();
  }
})();
