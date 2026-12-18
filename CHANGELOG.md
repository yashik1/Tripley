# Changelog

What changed, newest first. Details are in each commit; the plan is in `IMPLEMENTATION_PLAN.md` and the current state in `AUDIT_REPORT.md`.

## 18 December 2026: a fresh landing look

- **Travel doodles instead of the dot grid.** The paper behind the landing page, the home dashboard and the trip screens now has little line drawings: friends hand in hand, a dotted route to a pin, a plane, a camper van, a hot air balloon, a palm island and mountains (`src/components/travel-doodles.ts`, drawn by `PaperDoodles` in `Paper.tsx`).
- **The Spasso name is set in Shrikhand** (`@expo-google-fonts/shrikhand`), wherever the logo shows: the landing page, log-in and sign-up, and the home header.
- **The landing page top bar** is in the brand colour, with a white logo and a sunshine-yellow "Join Spasso" button. It stays at the top while the page scrolls.
- The camera emoji after the headline is gone.

## 16 December 2026: the app is now Spasso

- **New name: Spasso. New tagline: "Where group plans turn into easy memories."** `brand.json` holds both; `scripts/rename.cjs` renamed the name in the app's wording, edge functions, docs and tests.
- The tagline is the landing page headline and sits under the logo on the log-in and sign-up pages, in the web page's title and description, and in the store listing notes.
- The "Why Spasso" page moved to `/why-spasso`; `/why-tripley` sends people there.
- Shared trip pictures download as `spasso-story.jpg` / `spasso-square.jpg`.
- The database's own messages (the stale-location reminder, the referral month of Pro, the Trip Fun Pro message, the admin page errors) say Spasso (`20261226000000_spasso_name.sql`).
- The Android package and iOS bundle id are now `app.spasso`. On a phone it's a new app: install the Spasso build and remove the old Tripley one.
- Unchanged on purpose: the link scheme, storage keys on people's phones, and the Railway project names.

## 3 December 2026: ask about this trip

- **"Ask about this trip"**, from the plan tab and the trip overview (`src/app/trip/[id]/ask.tsx`).
- **The trip check, without AI.** It's worked out on the phone from what the app already has, and it's free for everyone (`src/lib/trip-check.ts`). It lists what's still open on the trip, each with a link to where it's sorted out:
  - no destination yet, or no dates;
  - days still to come with nothing planned;
  - nights with no stay booked;
  - stops whose times overlap;
  - the budget used up, or the pace of spending heading over it.
  It counts only what you can see (a friend's private booking isn't known to you, and it says so), and it shows when the trip was loaded. It's all the screen shows when the AI is off, needs Pro, or can't be reached.
- **Asking the AI** (`supabase/functions/trip-copilot`, `supabase/functions/_shared/trip-copilot.ts`). Ask a question about the trip and get a short answer, plus at most five suggested stops.
  - **What the app sends:** only the trip, the question and a request id.
  - **What the server reads, as you:** so only what you're allowed to see. That's the trip's dates, budget and currency; the plan from today; bookings shared with the group and already checked (no booking codes, addresses, notes or files); spending by category; the bucket list with vote counts; and the latest polls with who leads.
  - **What it never sends the AI:** names, anyone's location, private bookings or documents.
  - **What the answer shows:** the AI label, when the trip was read, and what it was read from.
  - **Suggestions:** each one says "not in the plan, not booked". They're kept only on days of the trip from today; one already in the plan that day (same name) or repeated is dropped, and times that don't make sense are cleared.
  - **Adding a suggestion:** it goes into the plan only after you confirm, as a normal stop you can change; dismissed ones never do.
  - **Limits on the AI:** it can't book, pay, message anyone or change the trip. Its instructions are to never invent prices, opening hours, availability or weather, and to never call a suggestion booked.
  - **Allowance:** each question uses one AI request from the monthly allowance. A failed one is given back.
  - **Switching the AI off** (the `ai_helpers` row): the server refuses new questions at once; apps already open show it's off within 5 minutes, when they next check the switch.
- **Database:** `reserve_ai_scan()` accepts the copilot's request path (`20261223000100_trip_copilot.sql`). Nothing else changes, and no new table: answers are kept for a day with the AI request, as the other AI helpers' are.
- **Privacy Policy:** says what answering a question reads and doesn't.

## 3 December 2026: comparing destinations

- **"Where to?" polls.** The polls tab offers "Where to?": a ranked poll of places found by search (towns, regions or countries), each saved with its map point. A place typed without picking a result is kept, without a point.
- **How the votes are counted, chosen up front.** Whoever starts it picks "Points for every place" (the Borda count ranked polls already used: a place everyone likes can win) or "Most first choices" (a tie goes to the one with more points). Each is explained on the form; everyone's vote counts the same, and the rule can't change once the poll is out. The poll card and the comparison say which rule is used.
- **Compare places.** Each "Where to?" poll links to a comparison (`src/lib/destination-compare.ts`, `src/components/DestinationCompare.tsx`):
  - **Where the group stands:** who leads, by how many points, how many people have it first, and whether it's in everyone's top 2; ties are called ties. How the winner is worked out is written out ("with 3 places, a first choice scores 3 points, a second 2…; everyone's vote counts the same").
  - **What each place would cost:** everyone can add their own guess for getting there, a night and a day, plus hours to get there and a note on where it's from. The comparison uses the middle of the group's guesses for each part, in the trip's currency, totalled per person for the trip's days and nights (or its chosen length; a 4-day guess is labelled as one). It says what nobody has estimated yet rather than counting it as 0.
  - **Against the budget:** each place's total against the budget per person.
  - **Who said what:** each estimate's author, date and note, and a link to the place's Wikivoyage guide.
  - **Choosing:** the organizer can make the leader the trip's destination, which sets its map point and time zone and looks up its photo.
- **Database:** `destination_estimates`, readable by people on the trip and written only through `set_destination_estimate()` (your own, while the trip is on); `create_destination_poll()` with the counting rule (`trip_polls.count_rule`); map points on poll options (`20261223000000_destination_compare.sql`).
- **Not included:** live prices, and season or weather context for each place. Live fares and room rates need a paid provider, and the free season data couldn't be reached from here to check it; both are left out rather than guessed.
- **Fixed: the dashboard browser test** expected the free-time line's exact text, but on the web the clock icon's name comes first. The app was right.

## 3 December 2026: budget insights

- **"Spending" on the bills tab.** Worked out from the bills, the budget and the plan already on the phone (`src/lib/budget-insights.ts`, `src/components/BudgetInsights.tsx`):
  - **What's left per day:** with a budget, what the group can spend each day to the end of the trip (today included), and each; before the trip, the budget per day of it.
  - **Where the pace leads:** during the trip, the average of the days that are over, and the total if each day still to come costs as much (or what's already on it, if more). Heading over the budget is a warning.
  - **A bar for each day** so far, against the daily budget (what's left after things booked ahead, per day). Tap or hover a day for what was spent and how it compares; "Show as list" has the same numbers. What was paid before the trip is mentioned, not drawn.
  - **Your share** against an even split of the budget.
  - **Stops still to come:** what they cost each (stop costs are per person), leaving out stops you said no to. Costs in another currency are converted at the rate of the group's latest bill in it; with no bill in that currency, they're counted as not converted rather than guessed.
- **Fixed: booking-email addresses** didn't show for addresses made since 2 December (see below).

## 3 December 2026: trip dashboard

- **"Needs you" on every trip.** The trip overview lists what the trip is waiting on from you, each opening the screen where it's done:
  - payments someone says they sent you, to confirm (marked "Soon");
  - a payment you sent that was marked not received (for a week);
  - free cancellation ending within 3 days, on bookings that are yours or you're on;
  - polls you haven't voted in (closing within 2 days: "Soon");
  - plans in the next 2 weeks you haven't answered, not your own (tomorrow's: "Soon");
  - bookings read from your emails to check, group tasks given to you, a bed to pick, and after the trip, settling up if you owe.
  It's worked out from data the screen already loads, one line per kind with a count, and goes away when there's nothing (`src/lib/attention.ts`, `src/components/NeedsYou.tsx`).
- **The overview changes with the trip.** Quick actions now sit near the top and suit where the trip is: picking dates and planning before it; packing next as it gets close; bills, photos, who's where and check-ins during it; settling up, memories and sharing after it. The parts below come in the order that matters then (planning progress first while planning, what's next first once dates are set, memories first afterwards).
- **Today's plan as a timeline.** On the day, each stop shows "✓ Done", "On now" or "Next · in 40 min" in the trip's own time zone (checked every minute), and the plan shows free time of an hour or more between stops (`src/lib/timeline.ts`).
- **Production file backups confirmed.** The first run by hand found Storage checks S3 signatures against its public address; fixed, then 7 files were copied and checked byte for byte, and a dry-run restore from the real backup matched all 7. The first full-history secret scan's 3 matches were made-up test values, now acknowledged one by one in `.gitleaksignore`.

## 2 December 2026: security hardening (from the external review)

- **Public trip links use 128-bit codes.**
  - **New links:** codes are 32 hex characters from Postgres's cryptographically secure generator (were 16, 64 bits).
  - **Older links:** links made before this keep working for 30 days after the update, then stop. The share screen shows when an older link stops and offers a new one.
  - **Nothing to learn by guessing:** expired, turned-off and unknown links all look the same.
  - **Booking-email addresses:** new addresses get 128-bit tokens too, as 26 characters (a–z, 2–7) so the address stays within email's 64 characters before the @. Existing addresses keep working. (`20261222000000_token_hardening.sql`, `20261222000200_inbox_token_fit.sql`)
- **Shared photos are served by the website, never as storage links.** Each photo on a public page is at `/s/<code>/photo/<n>`, and every request checks the link is still live. So turning a link off stops its photos at once, even a copied photo address. Before, they were 1-hour signed links. The Privacy Policy is updated (2 December 2026).
- **Request limits are counted in the database.**
  - **Shared limits:** the limits on public trip pages, their photos and cards, and calendar feeds now hold across restarts, deploys and several servers.
  - **Hashed addresses:** visitor addresses are stored only as hashes, and deleted within a day.
  - **Guessing:** an address that keeps asking for links that don't exist is cut off for an hour.
  - **Trusted address:** the visitor address comes from Railway's edge (`X-Real-IP`), which was checked to replace anything a client sends. Elsewhere, forwarding headers are ignored. (`20261222000100_rate_limits.sql`, `scripts/rate-limit.cjs`)
- **Uploaded files are backed up nightly**, next to the database dump.
  - **What's copied:** photos, receipts, documents and feedback screenshots from Storage's S3 endpoint into the backup bucket, only new or changed files.
  - **Deleted files:** their copies are kept 14 days, then removed. The Privacy Policy says so.
  - **Checked every night:** a random sample of copies is compared byte for byte with the originals.
  - **Restoring:** `node scripts/backup-files.cjs restore` puts files back (`scripts/backup-files.cjs`). Railway's own volume backups weren't possible: they need a Pro workspace.
- **CI supply chain.**
  - **Pinned:** GitHub Actions are pinned to commit SHAs and the gitleaks image to its digest.
  - **New checks:** Dependabot opens weekly grouped updates (npm and Actions), and CodeQL static analysis runs on pushes, pull requests and weekly.
  - **Advisories:** new ones in `cross-spawn` (critical, Windows-only) and `ws` (high) are fixed with version overrides.
- **CORS stays open, on purpose.** Checked live: the Supabase gateway answers every browser preflight itself (any origin, no credentials), so an allow-list in the functions would have been overridden. Sign-in uses bearer tokens, not cookies, so other sites can only make anonymous requests. AUDIT_REPORT section 0 has the details.
- **Secret scanning covers the whole Git history.** CI scans every pushed branch's history, not just the latest files. A weekly "Security" workflow scans every branch and tag. A local search of all 125 commits found only the test placeholders already allowed (AWS's documented example key and a dummy database password).

- **Log in you can't miss.** Log in on the home page was a thin text link in dark mode. It's now an outlined button, and both the log-in and sign-up forms start with a "Log in | Sign up" switch.
- **How friends can pay you is a dropdown.** The Profile no longer lists all 13 payment fields from every country. It shows the methods you use, each with a ✕ to remove it, and "Add a way to get paid" opens a list grouped by country, your usual currency's country first (`src/lib/payment-methods.ts`, `src/components/PaymentMethods.tsx`).
- **Fix: your colours stay put after a reload.** The account's saved appearance replaced this device's as soon as any profile appeared, even the offline copy restored on a reload (which counts as fresh for 20 seconds). So picking Dark and reloading quickly could flip the app back, and a reload could cut off the save to the account. Now a choice stays until the account has confirmed it (it's sent again if a save was cut off), and only a profile fetched after your choice (say, changed on another device) replaces it (`src/lib/theme-sync.ts`). Found by the themes browser test.
- **Fix: the Profile waits for your saved details.** Opening /profile directly could show an empty form before your profile arrived, and saving it would have erased your payment details.
- **A brighter, more colourful look.**
  - **Dark mode:** a deeper page, cards that clearly stand out, visible borders, brighter text and a brighter brand colour.
  - **Light mode:** crisper borders and darker grey text.
  - **Everywhere:** main buttons glow in your palette's colour; section titles have a brand-colour bar; text fields are filled, with a brand-colour ring while you type; the chosen side of a switch is in the brand colour. Feature tiles and payment methods use teal, coral, yellow and sky. On a computer, the Save bar is as wide as the page's content, not the screen.
  - **Readability:** every palette passes the readability checks, light and dark (`tests/unit/theme.test.ts`). Selected chips in dark mode now use dark text on the bright colour (white was hard to read).
- **CI:** browser test files are syntax-checked in the first job, so a broken test file fails in seconds rather than after the 15-minute browser run.
- **Fix: saving trip settings no longer undoes someone else's change.** The form saved every field, so a co-organizer whose screen still showed an older copy of the trip (from the offline cache, or opened before someone changed it) could wipe the dates just by renaming the trip. Save now sends only what you changed, keeping the destination with its map point and the two dates together, and fields you haven't touched show the trip as it is now (`src/lib/trip-details.ts`). Found by the roles browser test, which now checks it every run.
- **Flights: airport weather and Track live.** Flight bookings show the weather at the departure and arrival airports at the flight's times, from MET Norway (credited; only each airport's rounded map point is sent), with a note when strong wind, thunder, snow or fog can delay flights. "Track live" opens the flight on Flightradar24 or FlightAware, from two days before until the day after. Airports are matched by code ("Lisbon (LIS)") or city from a list of 3,179 airports with scheduled flights (OurAirports, public domain, `public/airports.json`). Privacy Policy updated.
- **Flight status archived.** The API.Market key was refused, so "Check flight status" failed on upcoming flights. The code, its typecheck and its unit tests stay; production no longer serves the `flight-status` function, the app hides the button and no longer asks the server (`EXPO_PUBLIC_FLIGHT_STATUS`, off unless "on"), and the Privacy Policy lists AeroDataBox and API.Market only in a build that has it on (updated 29 November 2026). The README says how to bring it back.

## 28 November 2026

- **Share this trip: Instagram first.** Once a link is made, the big button is "Share to Instagram": it copies the link (for the story's Link sticker) and opens the share sheet with the picture, Story or Post; on a computer the picture downloads and Instagram opens. Everything else moved under "Share image" (share sheet or save the picture) and "Share link" (Facebook, Threads, WhatsApp, X, Telegram, then LinkedIn, email, copy and more apps).
- **Share this trip on social media, without linking accounts.** "Share this trip" (on the overview and in Memories) makes a public link and a card picture for Instagram and TikTok stories and posts, WhatsApp, X, Facebook, Threads, LinkedIn, Telegram and email.
  - **You pick what's shown** each time: the basics always (name, destination, the credited destination photo, how many days and stops), plus the dates (off until the trip has ended), the day-by-day plan (sights, food and events only) and up to 12 photos you added yourself.
  - **Never shown:** money, bookings, documents, anyone's location, safety cards, where people stay, transport, or other people's names or photos.
  - **Anyone on the trip can share;** organizers see every link with who made it and can turn any off. Leaving the trip removes your links.
  - **The public page** has its own link-preview tags and is kept out of search engines; photos stay private and are handed out through 1-hour signed links. Turning a link off works at once.
  - New: migration `20261221000000_trip_shares.sql`, the `shared-trip` function, `scripts/share-page.cjs` and `scripts/share-card.cjs` (packages `@resvg/resvg-js` MPL-2.0, `@expo-google-fonts/inter` OFL, `jpeg-js` BSD-3), and a browser test (`tests/e2e/share.cjs`) that runs the real function in CI.
- **Privacy Policy and Terms:** a section on public links (updated 28 November 2026).

## 25 November 2026

- **Flight status now goes through API.Market, not RapidAPI.** The same AeroDataBox data, from AeroDataBox's official channel: `https://prod.api.market/api/v1/aedbx/aerodatabox` with the key in `x-api-market-key`. `FLIGHT_STATUS_HOST` is gone; the only setting is `FLIGHT_STATUS_API_KEY`, now an API.Market key. When the plan's quota is used up, people see "Flight status is busy. Try again later."; a rejected key or a used-up quota is logged as `flight_status_provider`. Still off until the key is set.
- **Privacy Policy:** names API.Market as the way flight numbers reach AeroDataBox (updated 25 November 2026).

## 24 November 2026: the implementation brief

### Additions (M4)
- **Fixes found by the new browser checks:** the safety card keeps showing "Saved." after saving; a card someone just shared shows when you reopen Safety; photo zip files carry people's real names, not "Me".
- **Flight status (off until a key is added).** A `flight-status` function asks AeroDataBox for a flight's status, times, terminal and gate, keeps each answer for 10 minutes, and limits how often each person can ask. Flight bookings show "Check flight status" from two days before departure, with the source and time checked. Until `FLIGHT_STATUS_API_KEY` is set, the function says it isn't set up and the app shows nothing. Automatic delay and cancellation alerts are not built yet. (`20261220000000_flight_status_cache.sql`)
- **Download photos.** Memories → "Download photos (zip)": every photo from the feed, the scrapbook and pinned places that you can see, as one zip with a folder per day and files named by who added them. Progress is shown; up to 300 MB at a time. On a phone it opens the share sheet. (new: `fflate`, MIT)
- **Safety.** A Safety page on each trip (from the overview):
  - the destination country's emergency numbers from Wikidata (CC0), credited and dated, with "check locally";
  - your safety card (emergency contact, travel insurance, medical notes), private unless you share it with the group;
  - "Everyone OK?" check-ins: anyone can ask, everyone answers "I'm safe" or "I need help" within 24 hours, and "I need help" tells the whole trip at once.
  - It says plainly that Tripley isn't an emergency service. (`20261219000000_safety.sql`)
- **Desktop layout.** In a browser 1024 px or wider, a trip's sections are in a sidebar: Overview, Plan, Map, Feed, Money, Bucket list, Polls, People, Bookings, Get ready, Trip Fun, Memories, Settings and Notifications (with the unread count), plus a trip switcher. Pages widen to 960 px. Phones and tablets keep the tab bar.

### Planning (M3)
- **Co-organizers.** The organizer can make anyone a co-organizer (People → Who helps organize). Co-organizers can edit the trip, its dates and plan, tidy posts, ideas and polls, and remove members. Only the organizer deletes the trip, chooses co-organizers or removes one. **Hand over the trip** makes someone else the organizer; you stay on as a co-organizer. (`20261218000000_co_organizer_enum.sql`, `20261218000100_roles_duplicate_archive.sql`)
- **Duplicate a trip.** Anyone on a trip can start their own copy (Trip settings → Duplicate trip). It brings the plan, moved to the new dates, the ideas, group tasks and your packing list. People, bills, bookings and photos stay behind.
- **Archive.** Hide a trip from your own list. My Trips now has sections: On now and upcoming, Planning, Past trips, and Archived (folded away).
- **What the group wants.** Each person can give a budget for the trip, interests, a pace, and food and access needs (People → What the group wants). Only you see your answers. The group sees them added up without names; the budget range appears once three people have given one. The AI plan draft uses the same totals, never names. (`20261217000000_member_prefs.sql`)
- **Who hasn't voted.** Open polls show "Waiting for: Ana, Ben" to everyone.
- **Reminders at the trip's local time.**
  - The evening before (from 19:00): tomorrow's plan.
  - An hour before each plan stop, to everyone who hasn't said "Not going".
  - Three hours before a flight, train, bus or ferry, and on the morning of a check-in, to the people it's for. A private booking reminds only its owner; a booking read from an email reminds nobody until it's checked.
  - Two days before free cancellation ends (a new "Free cancellation until" field on bookings).
  - 30 days before a document expires.
  - Each is sent once, as a notification and a push.
  - A "Reminders" switch in your notification settings turns them off.
  - The trip's time zone comes from the destination's map point (looked up on the device, without the network), else the organizer's phone. Trip settings show it and can switch it. (`20261216000000_reminders.sql`, new: `@photostructure/tz-lookup`, CC0)
- **Calendar alarms.** Plan stops and bookings in the calendar feed carry an alarm (1 hour and 3 hours before).
- **Plan stops have a type, a cost and a link.** Getting there, stay, activity, food, event, free time or note, shown as an icon on the plan; a cost per person (for information: it isn't a bill); a link to tickets or a menu (https only). Stops added from a booking get their type from it. (`20261215000000_stop_kinds_doc_categories.sql`)
- **Documents have a category and an expiry date.** Ticket, booking, insurance, ID or passport, visa, health or other. ID, visa and health papers start as "Only me". A passport or visa that runs out within 30 days, or before the trip ends, gets a warning. The person who added a document can change these details later.

### Money (M2)
- **Settle up in the fewest payments.** Balances suggest the smallest set of transfers that squares everyone (A owes B, B owes C: A pays C). "Person to person" is still there.
- **More ways to split.** Exact amounts, percentages (must make 100%) and shares (a couple counts as 2), as well as equally and by item. (`20261213000000_split_modes_enum.sql`, `20261213000100_split_modes_payers.sql`)
- **Several payers on one bill.** Each says what they paid; it must add up to the total. Balances divide every share between the payers in proportion, exact to the cent.
- **Export to a spreadsheet.** A CSV with every bill (a column per person), the payments, where everyone stands and the payments that would settle it. It protects against spreadsheet formulas in bill names. On a phone it opens the share sheet (new: `expo-sharing`, so the next Android build must be a fresh EAS build).
- **History.** Each bill shows who added it and each edit (what changed, before and after). Trip settings and Balances have an Activity log, which also covers payments recorded, confirmed or disputed, and people joining, leaving or changing role. Written by the database; nobody can edit it; votes stay out. (`20261214000000_trip_audit.sql`)
- **Fixes:**
  - A bill split by amounts, percentages or shares no longer says "Split equally".
  - Two browser checks that raced the page (the focus ring, the email review banner) now wait properly.

### Must-dos (M1)
- **Location is opt-in and time-limited.** Sharing starts off for new members. On the map you choose "For 1 hour", "Until tonight" or "Whole trip". It stops by itself then: a job switches it off, deletes the position and tells you. Positions are stored rounded to about 11 m. Existing members keep their setting. (`20261211000000_location_optin.sql`)
- **Every screen says when it can't load, with Try again.**
  - A trip that can't load gets its own page, with "My trips" to go back.
  - The tabs get an inline banner and keep working.
  - Offline, trip pages and My Trips say "Offline · last updated 10:42".
  - On the web, keyboard users get a visible focus ring, and reduced motion is respected.
- **Bookings read from a forwarded email are drafts until you check them.** A draft can't be shared, put in the plan, or appear in the calendar until it's reviewed. (`20261212000000_review_email_bookings.sql`)
- **New documents:** `AUDIT_REPORT.md`, `IMPLEMENTATION_PLAN.md` and this changelog.

### Closing the Wanderlog gaps
- **Forward booking emails** (Postmark inbound, off until it's set up): each person gets a private address per trip; the AI reads the PDF or the email's text; the read counts against the monthly AI allowance; limited to 20 emails a day. (`20261210000000_email_bookings.sql`, `email-booking` function)
- **Things to do:** a Wikivoyage guide on the ideas tab, credited, with one tap to add a place to ideas.
- **Add to calendar:** a private calendar link per person or per trip, for Google Calendar, Apple Calendar and Outlook. (`20261209000000_calendar_feed.sql`)
- **Trip budget:** a group budget, a category on every bill, per-person figures, and an over-budget warning. (`20261208000000_trip_budget.sql`)
- **Fixes:**
  - Trip Awards no longer flash "No votes yet" while loading.
  - Trip settings now look up a missing destination photo.
  - The calendar file escapes commas.

## 23 November 2026
- Crash reports (Sentry) and opt-in usage analytics (PostHog), off until their keys are set.
- Push notifications sent from the database; Google sign-in on the sign-up screen.
- Rename-ready brand config, an account deletion page, Play closed-test preparation.
- Nightly database backups to a Railway bucket, kept 14 days.
- Feedback from the profile; an admin page with the payments milestone counter.

## 22 November 2026
- Weather from MET Norway, with season tips beyond the forecast.
- A background-location disclosure before Android's prompt; AI helpers marked beta.
- AI helpers on our own Ollama server, free for everyone for now. Plan drafts are limited to the trip's dates and destination.

## 11–14 November 2026
- Destination photos behind each trip; themes (your colours, and trip themes).
- Trip Fun: food finds, soundtrack, scavenger hunt, scrapbook, awards, timeline, passport stamps.
- Earlier work (bills, balances, map, itinerary, polls, bookings, offline use, security hardening) is described in `docs/COMPLETE_ANALYSIS.md` and `docs/SECURITY_REVIEW.md`.
