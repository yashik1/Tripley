# Implementation plan: closing the gaps with the brief

Scope, order and milestones for the 16 gaps found in `AUDIT_REPORT.md`. Progress is in `CHANGELOG.md`.

## Status (24 November 2026)

All 16 items are built, tested and on the branch; the migrations are applied in production.

| Item | State |
|---|---|
| M1.1–M1.4 location opt-in, load errors, email review, documents | Done |
| M2.5–M2.8 fewest payments, exact/percent/shares, several payers, CSV + history | Done |
| M3.9 reminders | Done. Trips made earlier get a time zone when the organizer next opens them. |
| M3.10–M3.12 stop types and document categories, group preferences, co-organizers/duplicate/archive | Done. Templates don't carry stop types yet. |
| M4.13 safety, M4.14 desktop sidebar, M4.16 album download | Done |
| Airport weather and Track live (29 Nov, after the brief) | Done: MET Norway forecasts at a flight's airports, and links to Flightradar24 and FlightAware. |
| M4.15 flight status | Archived on 29 Nov: code and tests kept, not served and hidden in the app; the API.Market key was refused. The README says how to bring it back. |
| Share a trip on social media (28 Nov, after the brief) | Done: public link and card, you pick what's shown, organizers can turn links off. |

## Context
You shared a brief (written with ChatGPT after comparing Tripley with Wanderlog, TripIt, Lambus, Splitwise and Troupe) and asked what Tripley lacks and to make the changes.

**Done before this plan:** the Wanderlog gaps (budget, calendar feed, Wikivoyage guide, forward booking emails). They are pushed and deployed, and CI 55 is green. Live checks passed: the calendar route, Wikivoyage on real cities, and the email endpoint, which answers 503 until its password is set.

A read-only audit (three passes over code, SQL and tests) compared the app with the brief. Most of the brief already exists:
- group decisions (polls, ranked votes, dates);
- the collaborative plan (map, route order, comments, RSVPs);
- bookings and documents with AI reading;
- money (itemized splits, currencies with locked rates, kitty, pay links);
- offline use, packing, memories, templates and AI plan drafts;
- tests in CI.

You chose to build all 16 gaps:
- **Must-dos:**
  - location is on by default and has no time limit;
  - about 15 screens have no load-error state;
  - web has no keyboard focus outlines;
  - emailed bookings are saved without a review step;
  - the audit, plan and changelog documents are missing.
- **Money:** splits are only equal or by item, each bill has one payer, there is no "fewest payments" settle-up, no export and no edit history.
- **Planning:**
  - no reminders;
  - stops have no type, cost or link;
  - documents have no category or expiry date;
  - members can't record their preferences, and nobody sees who hasn't voted;
  - only organizer and member roles; there is no duplicate trip and no archive.
- **Additions:** safety card, desktop sidebar, flight status, photo album download.

Not built: public guides and community (the brief says to build moderation first), and new paid features.

## Rules (same as before)
- Push only to `claude/tender-johnson-cscqn1`.
- Migrations are forward-only and additive. New enum values go in their own migration file.
- One commit per feature, each with:
  - DB, unit and e2e tests where they apply;
  - lint, typecheck and `functions:check`;
  - green CI, deploy, and a live check where it is visible.
- No fake data. Every third-party source is credited, with its date.
- Read Expo SDK 58 APIs from the `node_modules` types (docs.expo.dev is blocked). Use `npx expo install` for packages.

## M1. Must-dos

### 1. Location: opt-in with a time limit
- **Migration:**
  - `trip_members.location_sharing` defaults to `false` for new joins. Existing rows keep their value.
  - New column `sharing_until timestamptz` (null = until the trip ends).
  - `can_share_location()` also requires `sharing_until is null or > now()`.
  - Cron `tripley-sharing-expiry` every 5 minutes: switch off expired sharing, delete the position, and notify "Location sharing stopped".
  - A trigger rounds stored lat/lng to 4 decimals (about 11 m).
- **App:**
  - The join screen and the map ask "Share my location?" with three choices: 1 hour, until tonight (the device's end of day), or the whole trip.
  - Shows "Sharing until 18:40" and Stop.
  - `updateMySharing` gets `sharing_until`.
- **Also:** copy in the privacy policy and the Play background-location doc.
- **Tests:**
  - DB: default off, expiry stops sharing, rounding.
  - e2e: join asks for a choice, expiry banner.

### 2. Errors, focus outlines, "last updated"
- Add a `QueryState`/`LoadError` to `src/components/ui.tsx`. It shows "Couldn't load … Try again" with `refetch`, and a different message when offline.
- Apply it to every data screen without one, including:
  - `bill/[billId]`, `plan/[itemId]`, `poll/[pollId]`, `post/[postId]`;
  - kitty, insights, stays and the Plan/Bills tabs.
- **Web:** a global `:focus-visible` outline (theme primary, 2px) and a "Skip to content" link.
- **Offline:**
  - A small `OfflineNote` in the trip header: "Offline · last updated 10:42", from `onlineManager` and the trip query's `dataUpdatedAt`.
  - It explains that edits wait to sync.
- **e2e:** abort the API route to show the error, then Retry works; go offline to show the note.

### 3. Review emailed bookings before they count
- **Migration:**
  - `trip_bookings.needs_review boolean default false`; email-made bookings are true.
  - Added to the owner's update grant; the guard only allows true→false.
  - Unreviewed bookings are left out of `calendar_feed`, `add_booking_to_plan` and reminders.
- **App:**
  - The card says "From your email · Review", opening `booking/new?bookingId=…&review=1` prefilled.
  - Saving marks it reviewed; "Share with the group" appears after that.
  - The notification opens the review screen.
- **Tests:** update the email-inbox e2e and DB tests.

### 4. Brief documents
- **`AUDIT_REPORT.md`** (written first, from this audit):
  - architecture, page and API inventory;
  - Working/Partial/Missing for each brief item;
  - security findings, with `docs/SECURITY_REVIEW.md` updated where it is out of date;
  - UX and accessibility findings;
  - tests and results, and the credentials still needed.
- **`IMPLEMENTATION_PLAN.md`:** this plan, as milestones.
- **`CHANGELOG.md`:** grouped by date.
- All three are updated as each milestone lands.

## M2. Money

### 5. Settle up in the fewest payments
- `simplifyDebts(net)` in `src/lib/balances.ts`: greedy matching of the biggest creditor with the biggest debtor, in integer minor units.
- Balances tab: a "Simplify: settle in N payments" toggle (on by default when it saves payments). It uses the existing settle flow and pay links.
- The settle-up reminders use the simplified amounts.
- **Unit tests:** totals are kept, and there are at most n−1 transfers.

### 6. Exact, percentage and share splits
- **Enum migration:** add `exact`, `percent` and `shares` to `split_mode`.
- **Second migration:**
  - new `bill_shares.input` int: the amount, basis points or weight, kept for editing;
  - `save_bill` copied from `20261208000000_trip_budget.sql` to accept the new modes. It still checks that the shares add up to the total and the base total.
- `src/lib/split.ts`: `exactSplit`, `percentSplit` (must total 100%) and `sharesSplit`, with largest-remainder rounding.
- **Bill form:** a mode picker with per-person inputs and a live "left to assign".
- **Tests:** unit (rounding, validation), DB (each mode saved and edited) and e2e.

### 7. Several payers on one bill
- **Migration:**
  - `bill_payers(bill_id, user_id, amount_minor, amount_base_minor)`;
  - view `bill_paid_amounts` (payers, or else `paid_by` with the total);
  - `save_bill` takes `payers`, which must sum to the total. `paid_by` becomes the largest payer, so older apps still work. Not allowed with a kitty.
- **Switch to the view:** the settle-up reminders and overview stats move to `bill_paid_amounts`; the client's `computePairBalances`/`netPerMember` use the payers.
- **Form:** "Paid by: one person / several", with amounts.
- **Tests:** DB, unit (balances) and e2e.

### 8. CSV export and edit history
- **Export:**
  - Built in `src/lib/export.ts`: bills (date, title, category, payers, currency, amount, base amount, one share column per person), plus balances and payments.
  - Web downloads a Blob. Native writes with `expo-file-system` and shares with `expo-sharing` (new, via `npx expo install`).
  - From the Balances tab.
- **History:**
  - Migration: a `trip_audit` table (trip, actor, entity, entity_id, action, summary jsonb, at). Members can read it; nobody can write it directly.
  - Triggers on bills (add, edit with what changed, delete), settlements (recorded, confirmed, disputed) and trip_members (joined, left, role changed).
  - Shown as "History" on the bill screen and an "Activity log" in trip settings. Votes stay out of it, so it doesn't expose ballots.
- **Tests:** DB (triggers, RLS), unit (CSV escaping) and e2e.

## M3. Planning and bookings

### 9. Reminders
- **Migration:**
  - `trips.timezone text`: from the destination point using `@photostructure/tz-lookup`, else the organizer's device; editable in settings.
  - `trip_bookings.cancel_by date`;
  - `reminder_log(user_id, key unique)` to make sends idempotent.
- **Cron `tripley-reminders` every 15 minutes, in trip-local time:**
  - an evening-before digest at 19:00;
  - 1 hour before a plan stop, 3 hours before a flight or train;
  - on the morning of a hotel check-in;
  - 2 days before a `cancel_by`;
  - 30 days before a document's expiry date.
  - Only to people who can see the item and have `notification_prefs.reminders` on. It goes through the existing notifications and push path.
- **Also:** a profile toggle, booking form fields, and VALARM in the calendar feed.
- **Tests:** DB (time zones, idempotent, privacy) and unit.

### 10. Stop types, cost and link; document categories and expiry
- **Migration:**
  - `itinerary_items`: `kind` (transport, stay, activity, food, event, free_time, note), `cost_minor`, `cost_currency`, `url` (https only).
  - `trip_documents`: `category` (ticket, booking, insurance, id, visa, health, other) and `expires_on`. ID and visa default to "Only me".
- **App:**
  - plan form chips, an icon per type in the plan list, cost and link;
  - the offline outbox carries the new fields;
  - the upload form gets a category and an expiry date.
- **Tests:** DB, unit and e2e.

### 11. Group preferences and who hasn't voted
- **Migration:** `trip_member_prefs`:
  - fields: budget (the trip's currency), interests (a fixed list), pace, diet, access needs, notes;
  - members can read; each person edits their own.
- **App:**
  - a "Your preferences" card;
  - a group summary on People (budget range and median, top interests, pace mix, needs);
  - the AI plan draft gets the summary without names;
  - polls show "Waiting for: Ana, Ben" to everyone, plus a reminder for the organizer.
- **Tests:** DB, unit (summary) and e2e.

### 12. Co-organizers, duplicate, archive
- **Enum migration:** add `co_organizer` to the role type.
- **Second migration:**
  - `is_trip_organizer()` covers organizer and co-organizer. Every use is audited.
  - Delete, transfer and promote stay with the owner (`trips.organizer_id`).
  - New `set_member_role()` and `transfer_trip()`.
  - `duplicate_trip(p_trip, p_start)` copies the plan with shifted days, ideas, tasks and theme, reusing the template copy logic in `20261126000000_trip_templates.sql`.
  - `trip_members.archived_at` is a personal archive.
- **App:**
  - People: "Make co-organizer" and "Hand over the trip";
  - Settings: "Duplicate trip";
  - My Trips sections: On now and upcoming, Planning, Past, Archived (collapsed).
- **Tests:** DB (permissions matrix) and e2e.

## M4. Additions

### 13. Safety card
- **Migration:**
  - `trip_safety(trip, user)`: emergency contact, insurance provider and policy, assistance phone, medical notes. Only you can see it, unless you tick "Share with the group".
  - `checkin_requests` and `trip_checkins`: "Ask everyone to check in" (rate limited), then each person taps "I'm safe". Open for 24 hours, and notifies.
- **App:**
  - a Safety screen;
  - local emergency numbers for the destination's country from Wikidata (P2852, CC0), credited with "check locally";
  - clear copy that this isn't an emergency service.
- **Also:** privacy policy update.
- **Tests:** DB (RLS) and e2e with Wikidata mocked.

### 14. Desktop sidebar layout
- At width ≥1024 on web, the trip tabs use `tabBarPosition: 'left'` (supported in this Expo Router version's bottom-tabs; types checked). Sections in the sidebar: Overview, Plan, Map, Feed, Money, Ideas, Polls, People, Bookings, Prepare, Fun, Memories, Settings.
- A trip switcher at the top, and the bell with its unread count.
- `Screen` max width goes to 960 on wide screens.
- Phones are unchanged.
- **Tests:** e2e at 1440, 1280, 768 and 390 widths, with screenshots.

### 15. Flight status (off until a key is added)
- **Edge function `flight-status`:**
  - a provider adapter (AeroDataBox first), using the `FLIGHT_STATUS_API_KEY` secret;
  - a 10-minute cache table, rate limited per user;
  - returns status, scheduled and estimated times, terminal, gate, source and when it was fetched;
  - answers `{configured:false}` without a key, and then the app shows nothing.
- **App:** on flight bookings within 48 hours, "Check status" with the source and its time.
- Delay and cancellation pushes: only once a key exists. One automatic check 3 hours before departure, from the reminders job.
- **Tests:** unit (adapter parsing and errors) and DB (cache).
- **Your part:** the API subscription and key, entered through the secure form, never in chat.

### 16. Photo album download
- "Download photos (zip)" in Memories:
  - fetches signed URLs for the trip's feed photos and scrapbook photos you can see;
  - zips them with `fflate` (new, pure JS) and file names by day;
  - web downloads it; native uses the share sheet;
  - shows progress and caps the size at 300 MB.
- **Tests:** unit (zip naming) and e2e (web download).

## Order and commits
M1 (1→4), then M2 (5→8), M3 (9→12), M4 (13→16). One commit per item, each pushed to the branch with CI green before the next deploy-visible item. After each milestone, update `AUDIT_REPORT.md` and `CHANGELOG.md`, and run a live check with a one-off Railway function that is deleted afterwards.

## Verification
- Local: `npx tsc --noEmit`, `npx expo lint`, `npm run -s functions:check` (with `node_modules/.bin` on PATH), `npx vitest run` (unit and DB), a web export, and gitleaks on the staged changes.
- CI: every browser suite, including the new ones: location-optin, load-errors, money-splits, reminders, roles, safety, desktop-layout, album.
- Live, after each deploy:
  - the migrations show as applied;
  - the access check lists exactly the expected signed-in and signed-out functions;
  - smoke calls through a one-off Railway function.
- Screenshots: desktop 1440 and mobile 390 of the redesigned screens, attached to the final report.

## What you'll need to do
- **Flight status:** an API.Market account subscribed to AeroDataBox, and its key as `FLIGHT_STATUS_API_KEY` on `functions`, when you want it on.
- **Still pending from earlier:**
  - Postmark: the account, `INBOUND_WEBHOOK_SECRET` on `functions` and `EXPO_PUBLIC_INBOUND_ADDRESS` on `web`;
  - the Google OAuth client;
  - Firebase/EAS;
  - the Sentry and PostHog keys;
  - backups for the storage volume;
  - the app's name before the Play upload.
- **New native module:** `expo-sharing` means the next Android build is a fresh EAS build; an over-the-air update isn't enough.
