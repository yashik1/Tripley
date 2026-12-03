# Tripley: audit against the implementation brief

**Date:** 24 November 2026.
**Branch:** `claude/tender-johnson-cscqn1` (live at https://web-production-f080e3.up.railway.app).
**Method:** read the code, schema and tests (three passes: money and bookings; location, safety and group decisions; app layout, plan and docs), checked live behaviour through deploy logs and one-off Railway checks, and ran the test suites (results at the end).

This report is updated as each milestone of `IMPLEMENTATION_PLAN.md` lands; `CHANGELOG.md` lists what changed.

## 0. External security review (2 December 2026)

An outside review (prepared with ChatGPT from the repository's documents, not a penetration test) listed hardening items. Each was checked against the code and the Railway configuration (setting names only: production values can't be read from here) before anything changed.

| Item | State | Evidence and what changed |
|---|---|---|
| Secret scan of the whole Git history | **Fixed** | CI's gitleaks scans each push's full history (`fetch-depth: 0`, no `--no-git`); `.github/workflows/security.yml` scans every branch and tag weekly. A local search of all 125 commits on all refs for common key formats found only `tests/unit/backup.test.ts`'s placeholders (AWS's documented example key, `p%40ss`), which gitleaks already accepts. The first full-history run in CI (commit e8391bd) found 3 matches, all made-up test values in older commits: the public jwt.io example token, a fake token-shaped string and a placeholder analytics key (the current files no longer match). They are acknowledged by exact fingerprint in `.gitleaksignore`, so the same rules still fail on anything new. Nothing to rotate. |
| Public link entropy | **Fixed** | Codes were 16 hex (64 bits). New ones are 32 hex (128 bits) from the random digits of two `gen_random_uuid()` values (cryptographically secure). Older links expire 30 days after the migration. Unknown, expired and turned-off links answer alike. Repeated misses cut an address off for an hour. Booking-email tokens go from 24 hex (96 bits) to 128 bits, written as 26 lowercase base32 characters (a–z, 2–7), not 32 hex: 32 hex pushed Postmark's own address past email's 64-character limit before the @, and the app wouldn't show it (caught by the browser test; the few 32-hex tokens were never shown and were replaced, `20261222000200_inbox_token_fit.sql`). Codes are stored as-is, not hashed, because the share screen has to show a link again to copy it. Calendar tokens were already 2×128 bits. Invite codes stay 12 hex (48 bits): joining needs an account, the organizer can turn the link off or make a new one, and 2^48 guesses aren't feasible. (`20261222000000_token_hardening.sql`, `tests/db/trip-shares.test.ts`) |
| Photos on public links | **Fixed** | They were 1-hour signed storage links. Now `/s/<code>/photo/<n>` asks the share function every time, and the function checks the link is live and reads the private bucket. Turning a link off stops its photos at once, even a copied address (browser test `share`). The card reads them the same way. |
| Rate limits and forwarded addresses | **Fixed** | Public pages, photos, cards and calendar feeds are counted in the database (`rate_hit()`: an atomic upsert, service role only, hashed buckets, pruned hourly), with an in-memory fallback if it's unreachable. Verified on Railway with a test service: the edge replaces client-sent `X-Forwarded-For` and `X-Real-IP` (spoofed values never arrived), while `X-Envoy-External-Address` passes through and is never used. The site uses `X-Real-IP` behind Railway and the socket address elsewhere. The edge functions' own per-instance limits stay as flood guards; their real quotas (AI, emails, share links, feedback) were already in the database. (`20261222000100_rate_limits.sql`, `tests/db/rate-limits.test.ts`, including 12 concurrent connections) |
| Sign-in settings | **Needs the owner** | `auth` has no `GOTRUE_SMTP_HOST`/`USER`/`PASS`, so it can't send email. Email confirmation (`GOTRUE_MAILER_AUTOCONFIRM=false`) can't be required until SMTP works. GoTrue's built-in rate limits apply; no CAPTCHA is set. See section 9. |
| Backups include uploaded files | **Fixed** (files) / **Not possible** (volume backups) | Railway volume backups and schedules were refused (they need a Pro workspace). Instead, the nightly job also copies new and changed files from Storage's S3 endpoint into the backup bucket, keeps deleted files' copies 14 days, and checks a random 10 byte for byte every night. `node scripts/backup-files.cjs restore` puts them back. The database restore is tested in CI (`tests/db/backup.test.ts`); file copy, retention and restore in `tests/unit/backup-files.test.ts`. **Production, 3 December 2026 (run by hand):** the first run's file step was refused by Storage (`SignatureDoesNotMatch`: with `STORAGE_PUBLIC_URL` set, Storage checks signatures against that host), fixed in 2b809bc. The next run logged `backup_done` (116 tables, 1.29 MB) and `files_done` (7 files copied, 7 checked byte for byte, 0 mismatched). A one-off service then ran `restore --dry-run` against the real backup: `files_restore_done` with 0 to restore and 7 already matching by SHA-256. |
| CORS | **Accepted risk** | Checked live with a test service: the Supabase gateway (Kong's CORS plugin in the `onepush-dev/supabase-gateway` image) answers every preflight itself and echoes any origin, with no `Access-Control-Allow-Credentials`. So a function-level allow-list would be overridden, and it wasn't shipped. The risk is small: sign-in uses bearer tokens kept by the app, not cookies, so another site can only make anonymous requests, and every API and function checks the caller's token, webhook secret or service key. To tighten it: a gateway image with an origin list. |
| Browser security headers | **Already implemented** | CSP with `frame-ancestors 'none'`, HSTS, `nosniff` and `Referrer-Policy` in `serve-web.cjs`, covered by unit and browser tests. |
| CI supply chain | **Fixed** | Actions are pinned to commit SHAs (checkout, setup-node and upload-artifact v4) and the gitleaks image to its digest. Dependabot opens weekly grouped updates for npm (Expo packages excluded: they move with the SDK) and for Actions. CodeQL (security-extended) runs on pushes, pull requests and weekly. New advisories on 2 December (cross-spawn critical, Windows-only command injection; ws high, denial of service) are fixed with overrides; 3 below "high" remain (glob and terser moderate, node-forge low, all in build tools). Container scanning: the only built image (`backup`) is Alpine plus Node and the Postgres client, pinned by version. |
| Account deletion and offline copy | **Already implemented** | Tested end to end by the `delete-account` browser test, which also checks nothing is left on the device. Share links go with membership; photos on public links now stop at once (above); file backups follow within 14 days. |
| Support email and legal text | **Needs the owner** | `EXPO_PUBLIC_SUPPORT_EMAIL` isn't set on `web`. The policy now describes shared photos and file backups accurately (updated 2 December 2026). A lawyer should review it before a commercial launch. |

Not done here: a penetration test, a DAST scan against staging (there's no staging environment), MFA or passkeys (GoTrue supports TOTP; needs app screens and SMTP first), and GitHub secret scanning with push protection (free for this public repository; Settings → Code security).

## 1. Architecture

| Part | What it is |
|---|---|
| App | Expo SDK 58 (React Native 0.84, Expo Router), one codebase for iPhone, Android and the web (react-native-web). TypeScript, TanStack Query with a persisted offline copy, an offline outbox for bills and plan stops. |
| Backend | Self-hosted Supabase on Railway: Postgres 15 with Row Level Security on every table, GoTrue auth, Storage (private buckets), Realtime, PostgREST, Kong gateway. 36 forward-only migrations (`supabase/migrations`), applied by `scripts/migrate.cjs` before each web deploy, which also checks function privileges against `supabase/expected-privileges.json`. |
| Server code | Deno edge functions behind a router (`supabase/functions/main`): `scan-receipt`, `read-booking`, `plan-draft`, `send-push`, `revenuecat-webhook`, `email-booking`. Logic in `_shared/*.ts`, unit tested under Node. |
| AI | An open model (`qwen3-vl:4b-instruct`) on our own Ollama service; Claude can be switched on with a key. Monthly allowance per person, reserved and refunded in the database. |
| Web server | `scripts/serve-web.cjs`: the exported app, security headers (CSP, HSTS, frame-ancestors none), `/cal/<token>.ics` calendar feeds, robots and sitemap. |
| Jobs | pg_cron: location purge, stale-location nudge, settle-up reminders, location-sharing expiry, trip reminders (every 15 minutes). Nightly database backups to a Railway bucket (`backup/`). |
| Third parties | MET Norway (weather), Frankfurter (ECB rates), Photon (place search), OpenFreeMap (map tiles), Wikipedia/Commons (destination photos), Wikivoyage (things to do), Expo push, RevenueCat (Pro), Postmark (forwarded emails, off until set up), Sentry and PostHog (both off until keys). |
| CI | GitHub Actions: typecheck, Deno check, lint, dependency advisories, gitleaks, unit and database tests (Postgres 16), web build, iPhone and Android bundles, native project generation, 28 browser suites against a local Supabase. |

## 2. Page inventory

Every route is a file in `src/app`. All data screens load through TanStack Query; since this audit, every one shows an error with **Try again** when it can't load (see 5).

| Area | Routes | Notes |
|---|---|---|
| Public | `/home` (landing), `/why-tripley`, `/privacy`, `/terms`, `/account-deletion`, `/explore` | Readable signed out; in the sitemap. |
| Account | `/sign-up`, `/sign-in`, `/verify`, `/forgot-password`, `/reset-password`, `/welcome`, `/setup`, `/auth/callback`, `/profile`, `/delete-account`, `/notifications`, `/passport`, `/pro`, `/feedback`, `/battery-help` | Password, email code, phone, Google, Apple and guest sign-in are switchable by environment. |
| Trips | `/` (My trips), `/trips/new`, `/join/[code]` | |
| Trip tabs | overview, plan, map, feed, bills, balances, ideas, polls, people | Bottom tabs on phones and tablets; a sidebar on desktop browsers from 1024 px (M4.14), with every section, a trip switcher and the bell. |
| Trip pages | bill (new, detail), settle, kitty, plan (new, detail, AI draft), map places (new, detail), find a friend, posts, polls (new, detail), ideas, dates, stays (new, split), bookings, booking form, prepare (packing, tasks), challenges, insights (organizer), memories, settings, invite, Trip Fun (awards, food, memory, missions, scrapbook, soundtrack, timeline, wheel) | |
| Admin | `/admin` | Only for app admins (`is_app_admin`); feedback and the milestone counter. |

## 3. API inventory

- **Tables** (PostgREST, all with RLS): trips, trip_members, invitations, bills (+ items, shares), settlements, kitties, places, member_locations, itinerary (+ comments, RSVPs), posts (+ comments, reactions), polls (+ options, votes, ranks), suggestions (+ votes), availability, tasks, packing, challenges, stays (+ rooms, beds), bookings, documents, Trip Fun tables, notifications, push tokens, templates, feedback, calendar tokens, trip inboxes.
- **RPCs callable signed in:** 72 (listed in `supabase/expected-privileges.json`). Signed out: only `trip_preview` (invite preview) and `calendar_feed` (with a private token). Every deploy fails if this list changes unexpectedly.
- **Edge functions:** `scan-receipt`, `read-booking`, `plan-draft` (user JWT, quota, rate limits); `send-push` (database trigger over the private network); `revenuecat-webhook` (shared secret, idempotent); `email-booking` (basic auth, off until its password is set).
- **Web routes:** `/cal/<64 hex>.ics?trip=`, `/robots.txt`, `/sitemap.xml`, `/.well-known/assetlinks.json` and `apple-app-site-association`.

## 4. Feature status against the brief

Working = built, persisted, permission-checked in the database and covered by tests. Partial = works but lacks part of the brief. Missing = not built. Each Missing or Partial row names the milestone that addresses it.

### Journeys A–E

| Brief item | Status | Evidence / plan |
|---|---|---|
| Create a trip (name, destination or undecided, dates or flexible, currency) | Working | `trips/new`; destination optional; dates can be found later (`dates`). |
| Invite by link or email, accept or decline | Working | invite codes (regenerable, can be switched off), email and phone invitations, `respond_to_invitation`. |
| Members add availability; group finds dates | Working | `set_date_window`, `trip_availability`, best stretches, organizer confirms. |
| Destination voting | Partial | Generic polls (single, multiple, ranked). No dedicated destination flow. |
| Itinerary by day and time, map, comments, RSVP, conflicts | Working | `itinerary_items`, comments, RSVPs, clash detection, route order. |
| Stop type, cost, link, attachments | Working (M3.10) | `itinerary_items.kind`, `cost_minor`/`cost_currency`, `url` (https only, checked in the database). Attachments: documents can be linked to bookings, not to stops. |
| Budget per group and per person, categories | Working | `trips.budget_minor`, bill categories (no "fees" yet → M2). |
| Expenses with payer, participants, currency, receipt | Working | Itemized and equal splits, receipts with AI reading, locked ECB rates with source and date. |
| Exact / percentage / shares splits | Working (M2.6) | `src/lib/split.ts`; `save_bill` checks percentages make 100% and shares are 1–1000. |
| Several payers on one bill | Working (M2.7) | `bill_payers`; balances divide each share between payers in proportion. |
| Low-transfer settlement plan | Working (M2.5) | `simplifyDebts` in `src/lib/balances.ts`; shown by default when it saves payments. |
| Repayments recorded as confirmed, not implied | Working | settlements `paid → confirmed / disputed`, only the receiver confirms. |
| Export (CSV/PDF) | Working (M2.8), CSV only | Balances → Export to spreadsheet; formula-safe cells. |
| Edit history for expenses, settlements, permissions | Working (M2.8) | `trip_audit`, written by triggers, read-only for the trip; bill History and the Activity log. |
| Tickets and documents, private, expiring links | Working | `trip-docs` bucket, signed URLs, "Only me", offline copies by choice. |
| Document categories (insurance, ID, visa) and expiry | Working (M3.10) | `trip_documents.category`, `expires_on`; ID, visa and health start as “Only me”; warnings 30 days ahead or when it runs out before the trip ends. |
| AI-read bookings reviewed before saving | Working (fixed) | Files: always a review form. Forwarded emails: were saved straight away; **now drafts until checked** (M1.3). |
| Reminders: check-in, departure, cancellation, expiry | Working (M3.9) | `send_due_reminders()` at the trip's local time (`trips.timezone`): evening-before plan, 1 h before stops, 3 h before journeys, check-in morning, 2 days before free cancellation, 30 days before a document expires. Once each (`reminder_log`); a profile switch turns them off. Calendar feed events carry alarms. |
| Share a trip on social media | Working (28 Nov) | "Share this trip": a public link (`/s/<code>`) with link-preview tags and a card picture in three sizes, no account linking. The maker picks dates, plan and up to 12 of their own photos; money, bookings, documents, locations, safety cards, stays, transport and other people's names and photos are never shown. Organizers can turn off any link; leaving the trip removes yours. `shared_trip()` is service-role only and photos go out through 1-hour signed links (no public copies). Not built: Instagram's own "Share to Stories" button (needs a Facebook App ID), view counts. |
| Airport weather and Track live | Working (29 Nov) | Flight bookings: MET Norway forecast at both airports at the flight's times, with a delay note for strong wind, thunder, snow or fog; "Track live" opens Flightradar24 or FlightAware. Airports from OurAirports (public domain), matched by code or city. Not in-app flight status (that stays archived). |
| Flight status | Archived (M4.15, 29 Nov) | Code kept (AeroDataBox through API.Market, 10-minute cache, per-person limit) with its checks, but not served and hidden in the app (`EXPO_PUBLIC_FLIGHT_STATUS` off), after the API.Market key was refused. See the README to bring it back. |
| Weather with source and time | Working | MET Norway, credited, for packing suggestions. |
| Live location: opt-in, explained, stoppable, time-limited | Working (fixed) | Was **on by default** (contradicting the privacy policy) with no time limit; **now off until chosen, for 1 hour / tonight / whole trip**, stored at ~11 m (M1.1). |
| Meeting points, saved places | Working | Pinned places with arrival alerts. |
| Offline essentials, "last synced" | Working (fixed) | Offline copy and outbox existed; **"Offline · last updated" note added** (M1.2). |
| Packing lists, shared tasks | Working | Weather- and theme-aware suggestions; group tasks with owners. |
| Emergency info, insurance, check-in | Working (M4.13) | Safety page: emergency numbers from Wikidata (P2852, credited, "check locally"), a safety card private unless shared (`trip_safety`), "Everyone OK?" check-ins with "I need help" (`request_checkin`, `answer_checkin`). Says it isn't an emergency service. |
| Explore: destinations and things to do | Partial | Curated destinations; Wikivoyage guide per destination with one-tap add to ideas. No filters. |
| Memories: album, timeline, recap | Working | Scrapbook, timeline, recap text, and "Download photos (zip)" (M4.16): every photo you can see, a folder per day, up to 300 MB. |
| Duplicate a trip | Working (M3.12) | `duplicate_trip()`: the plan moved to new dates, ideas, group tasks and your packing list. |
| Public guides and community | Not built (on purpose) | The brief asks for moderation first. |
| Calendar export | Working | Private webcal/Google link per person or trip. |
| Forward booking emails | Working, off until Postmark is set up | `email-booking`; drafts need a review. |

### Roles, group decisions, AI

| Brief item | Status | Evidence / plan |
|---|---|---|
| Organizer and member permissions, enforced in the database | Working | RLS and security-definer RPCs; tested across 29 database suites. |
| Co-organizers, hand-over | Working (M3.12) | `co_organizer` role; `is_trip_organizer()` covers both (every use checked); deleting, handing over and choosing co-organizers stay with the owner (`set_member_role`, `transfer_trip`). |
| Member preferences (budget, interests, pace, needs) | Working (M3.11) | `trip_member_prefs`: each person reads only their own; the group gets `trip_prefs_summary()` without names (budget range from 3 answers); the AI plan draft gets the same totals. |
| Who hasn't voted | Working (M3.11) | Open polls show “Waiting for: …” to everyone; dates and preferences too. |
| AI plan draft with approval | Working | Nothing is added until picked. |
| AI fallback when the model is unavailable | Working | Reads are refunded, the app explains, manual entry always works. |

## 5. Bugs found and fixed during this audit

| Severity | Problem | Fix |
|---|---|---|
| High (privacy) | `trip_members.location_sharing` defaulted to **true**, so joining a trip started sharing; the privacy policy said it was off until turned on. | Default off, explicit choice with a time limit, expiry job, rounding (`20261211000000_location_optin.sql`). |
| High (trust) | Bookings read from forwarded emails were saved without a review step. | Drafts until checked; enforced in the database (`20261212000000_review_email_bookings.sql`). |
| Medium | About 15 screens showed an endless spinner or a blank page when loading failed; no Retry anywhere but the dashboard. | `LoadError` / `QueryError` with Try again on every data screen; whole-trip failure page. |
| Medium | Trip Awards briefly showed "No votes yet" while votes loaded. | "Counting the votes…" until loaded. |
| Medium | Trip settings could stay on "Looking for a photo…" forever after an offline save. | Shared one-time lookup hook. |
| Low | No visible keyboard focus on web. | Global `:focus-visible` ring; reduced-motion respected. |

## 6. Security review

Scope: code, schema, policies and configuration in this repository; not a penetration test of the hosting provider, and a scanner finding nothing is not proof of safety. Earlier findings and fixes are in `docs/SECURITY_REVIEW.md` (12 findings, all fixed: webhook idempotency, AI quota races, kitty double spend, function privileges, offline cache isolation, storage limits, CSP and more).

| Area | Finding | Status |
|---|---|---|
| Access control / IDOR | Every trip table checks membership in RLS; RPCs are security definer with membership checks; the privilege list is enforced at deploy. Tested by changing ids across trips (`tests/db/rls.test.ts`, `security.test.ts`). | OK |
| Destination estimates | `destination_estimates` (3 December 2026): people on the trip can read them; nobody writes the table directly. `set_destination_estimate()` saves only the caller's own row, for a place in a "Where to?" poll of a trip they're on and that hasn't ended, with amounts of 0 or more and 0–72 hours. Rows go when the person leaves or the place is removed. Estimates are labelled as guesses, never as prices. (`20261223000000_destination_compare.sql`, `tests/db/destinations.test.ts`) | OK |
| AI trip copilot | `trip-copilot` (3 December 2026) reads the trip with the caller's own token, so RLS decides what it sees; unknown or not-yours trips get 403. It selects named fields only: shared, checked bookings without codes, addresses, notes or files; a member count, not names; no locations or documents. The question (3–300 characters) and the trip data are quoted as data in the prompt. The answer is cleaned (ids removed, length capped, suggestions only on trip days from today, valid times, at most 5). It writes nothing: a suggestion is added by the person, after a confirmation, through the normal insert and its RLS. Quota and per-minute and per-IP limits are shared with the other AI helpers (`reserve_ai_scan`, path `ai-ask-<uuid>`, released on failure). Logs carry event names and counts only. (`supabase/functions/_shared/trip-copilot.ts`, `tests/unit/trip-copilot.test.ts`, `tests/db/bookings.test.ts`, `tests/e2e/ask.cjs`) | OK; a model can still answer wrongly, so it's labelled Beta and the answer says what it was based on |
| Location | Now opt-in, time-limited, rounded, latest position only, deleted on stop, leave and trip end. | Fixed (M1.1) |
| Files | Private buckets, path rules per trip, size and type limits, signed expiring URLs, uploads rate-limited. | OK |
| Webhooks | RevenueCat (bearer secret, idempotent, ordered), Postmark (basic auth, constant-time compare, 403 for unprocessable), push (claim-once). | OK |
| Rate limits | Sign-in (GoTrue), invitations, uploads, AI (per minute, per month, per IP), calendar feed (per IP), email import (per day). | OK |
| Secrets | gitleaks in CI; no secrets in the repo; Railway variables (production reads are not available to this assistant by design). | OK |
| Logging | Functions log event names and counts, never content, tokens or addresses (tested). | OK |
| Headers | CSP without unsafe-eval, HSTS, frame-ancestors none, nosniff, referrer policy; tested. | OK |
| Audit history | No history of who changed a bill, payment or role. | Missing → M2.8 |
| Dependencies | `npm audit` fails CI on high or critical. | OK |

## 7. UX and accessibility

| Finding | Status |
|---|---|
| Icon-only buttons have labels (`IconButton` requires one); buttons and chips set roles and states. | OK |
| Reduced motion respected in animated components; now also on web. | OK |
| Keyboard focus visible on web. | Fixed |
| Loading, empty, error and success states. | Fixed (error states) |
| Desktop uses a 720 px phone-style column with bottom tabs. | Fixed (M4.14): sidebar from 1024 px, pages up to 960 px wide. |
| My Trips doesn't separate upcoming, past and archived. | Fixed (M3.12): sections and a personal archive. |
| Colour isn't the only signal (statuses have text). | OK |

## 8. Tests run (24 November 2026, after M1–M4)

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`), Deno check of all 8 functions, lint | Pass |
| Unit and database (Vitest; database files on Postgres 16) | 101 files, 926 tests passed |
| Web and Android bundles (`expo export`) | Build |
| Browser (Playwright, 31 suites in CI against a local Supabase) | CI run 64 green on the final code, all suites. Runs 57–63 each failed on one or two checks, fixed one by one: four were test expectations, three were app bugs (the safety card's "Saved.", stale shared safety cards, "Me" in photo file names). |
| Production deploy (Railway, this branch) | Every migration through `20261219000000_safety` applied; access check passed (signed out: `calendar_feed`, `trip_preview`; signed in: 79 functions); cron `tripley-reminders` scheduled |
| Live checks (one-off Railway function, before M1) | Calendar route, CSP, Wikivoyage on real cities, email endpoint (503 until configured) |

## 9. Still needed from outside

| What | For |
|---|---|
| Postmark account; `INBOUND_WEBHOOK_SECRET` on `functions`; `EXPO_PUBLIC_INBOUND_ADDRESS` on `web` | Forwarded booking emails |
| (Archived) a working API.Market key for AeroDataBox, only if flight status is brought back | Flight status (M4.15), archived 29 Nov |
| Google OAuth client | Google sign-in |
| Firebase project and EAS credentials | Android push and store builds |
| Sentry DSN, PostHog key | Crash reports, opt-in analytics |
| Backups for the storage volume | Files (the database is already backed up nightly) |
| The app's final name | Before the Play upload |
