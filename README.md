# Spasso

*Where group plans turn into easy memories.* Group trips without the "where are you?" texts and the spreadsheet at the end.

**Live:** https://web-production-f080e3.up.railway.app (sign up with email and password, or try it as a guest)

- **Live map.** Location is off until you choose to share it on the trip's map, for 1 hour, until tonight or the whole trip; then the group sees each other, even with the app closed (iPhone & Android). Stop anytime; it stops by itself at the time you chose (a job every 5 minutes switches it off and tells you) and when the trip ends. Positions are stored rounded to about 11 m.
- **Places, pins and arrival alerts.** Pin where you're staying, the airport, a meeting point, a great find or a photo memory. Places with alerts on tell the group "Cleo arrived at Hotel Artemide" (once per 30 minutes, never for where someone already was; each person can turn alerts off).
- **Find a lost friend.** A big arrow and "Ana is 50 m south of you" for crowds and markets. It turns with the phone's compass where there is one (iPhone, Android, Chrome on Android, Safari on iPhone after a tap).
- **Invite by link or in the app.** The organizer shares a link or QR code (WhatsApp, SMS…), or invites people already on Spasso by phone number or email. They tap Accept.
- **Bills split for you.** Whoever paid adds the bill, taps who had which item, and Spasso works out every share: shared items, tax, service, tip, discounts, other currencies. No maths. People who were within 150 m of the payer are picked automatically ("Split between the 2 of you here"), with one tap to include everyone.
- **Locked exchange rates.** A foreign-currency bill uses the European Central Bank rate for its date (or one you type), locked when saved and shown on the bill, so later swings never change anyone's share.
- **More ways to split and pay.** Besides "who had what" and "split equally": exact amounts, percentages (must make 100%) or shares (a couple counts as 2), and bills paid by several people (each says what they paid; every share is divided between the payers in proportion, exact to the cent). `src/lib/split.ts`, migrations `20261213000000_split_modes_enum.sql` and `20261213000100_split_modes_payers.sql`.
- **Export and history.** Balances → "Export to spreadsheet" saves a CSV of every bill (a column per person), the payments and where everyone stands (web: a download; phones: the share sheet). Each bill shows its history, and trip settings has an Activity log: bills added, edited (what changed) or deleted, payments recorded, confirmed or disputed, people joining and leaving. Written by the database, readable by the trip, editable by nobody; votes stay out of it. `src/lib/export.ts`, `src/lib/audit.ts`, migration `20261214000000_trip_audit.sql`.
- **Stop types, costs and links; document categories and expiry.** Each plan stop can say what it is (an icon on the plan), what it costs per person and link to its tickets or menu (https only, checked by the database). Documents are tickets, bookings, insurance, ID, visa or health papers (the last three start as “Only me”), with an optional expiry date and a warning before it runs out. Migration `20261215000000_stop_kinds_doc_categories.sql`.
- **Reminders.** At the trip's local time (its time zone comes from the destination's map point, else the organizer's phone): the evening before, an hour before plan stops, three hours before journeys, the morning of a check-in, two days before free cancellation ends, and 30 days before a document expires. Only to people who can see the item, once each, with a switch to turn them off. Sent by the database (`send_due_reminders()`, every 15 minutes) through the usual notifications and push. Migration `20261216000000_reminders.sql`.
- **What the group wants.** Budgets, interests, pace and food or access needs per person, private to each person; the group and the AI plan draft see only totals without names (`trip_prefs_summary()`, budget range from three answers). Open polls show who hasn't voted. Migration `20261217000000_member_prefs.sql`.
- **Co-organizers, hand-over, duplicate and archive.** A co-organizer role (everything the organizer does day to day except deleting the trip, handing it over or choosing co-organizers), handing a trip to another member, duplicating a trip into a new one of your own (the plan moved to new dates), and a personal archive, with My Trips in sections. Migrations `20261218000000_co_organizer_enum.sql` and `20261218000100_roles_duplicate_archive.sql`.
- **Desktop layout.** From 1024 px wide in a browser, the trip's sections move to a sidebar (`src/components/TripSidebar.tsx`) with a trip switcher and notifications; pages widen to 960 px. Phones and tablets keep the bottom tabs.
- **Safety.** Emergency numbers for the destination from Wikidata (P2852, CC0, credited, "check locally"), a safety card that's private unless shared, and "Everyone OK?" check-ins with "I need help" that tells the whole trip. Not an emergency service, and it says so. Migration `20261219000000_safety.sql`, `src/lib/emergency.ts`.
- **Download photos.** Memories → "Download photos (zip)" puts every trip photo you can see in one zip, a folder per day, up to 300 MB (`src/lib/album.ts`, `fflate`).
- **Share this trip (social media, no account linking).** Anyone on a trip makes a public link (`/s/<code>`) and a card picture (Story 1080×1920, Post 1080×1080, link preview 1200×630), then shares them: **Share to Instagram** first (copies the link for a story's Link sticker and opens the share sheet with the picture; on a computer the picture downloads and Instagram's site opens), then **Share image** (the share sheet, or save the picture) and **Share link** (Facebook, Threads, WhatsApp, X, Telegram, LinkedIn, email, copy, more apps). Each link shows the basics plus only what its maker picks: the dates, the day-by-day plan (sights, food, events; never stays or transport) and up to 12 photos they added. Never money, bookings, documents, locations, safety cards or other people's names or photos. Organizers see and can turn off every link on their trip. Migrations `20261221000000_trip_shares.sql` (`shared_trip()` is service-role only) and `20261222000000_token_hardening.sql` (codes are 32 hex characters, 128 random bits; links made before it, with 16, expire 30 days after it ran and are then treated like links that never existed). The chosen photos are never handed out as storage links: the page shows them at `/s/<code>/photo/<n>`, and every such request asks the `shared-trip` function, which checks the link is still live and reads the photo from the private bucket (no public copies, `Cache-Control: no-store`). The web server makes the page (`scripts/share-page.cjs`, Open Graph tags, `noindex`) and the card (`scripts/share-card.cjs`: resvg + Inter, saved as JPEG). It asks the function on every request (a link that's turned off stops at once) and only reuses a card it already drew. The web server finds the function at `<EXPO_PUBLIC_SUPABASE_URL>/functions/v1/shared-trip` (or `SHARED_TRIP_URL`).
- **Flights: airport weather and Track live.** On flight bookings: the forecast at the departure and arrival airports at the flight's times (MET Norway Locationforecast, credited; only the airport's rounded map point is sent), with a note when wind, thunder, snow or fog can delay flights, from 9 days before; and "Track live", which opens the flight on Flightradar24 or FlightAware (their live map, status, delays and gates), from two days before until the day after. Airports come from `public/airports.json` (3,179 airports with scheduled flights; OurAirports, public domain), fetched once when a flight needs it; rebuild it with `scripts/build-airports.cjs`. `src/lib/airports.ts`, `src/lib/flight-weather.ts`, `src/lib/flight-number.ts`, `src/components/FlightExtras.tsx`.
- **Flight status (archived: kept, off in production).** `supabase/functions/flight-status` with an AeroDataBox adapter through API.Market (`_shared/flight.ts`, key in `x-api-market-key`), a 10-minute cache and a per-person limit. Archived on 29 November 2026 because the API.Market key was refused: the code, its typecheck and its unit tests stay, but the router doesn't serve it and the app hides it. To bring it back: add `flight-status` to the router's list in `supabase/functions/main/index.ts`, set `FLIGHT_STATUS_API_KEY` (a working API.Market key) on the functions service, and build the app with `EXPO_PUBLIC_FLIGHT_STATUS=on` (`src/lib/features.ts`).
- **Fewest payments.** Balances work out the fewest transfers that make everyone square (A owes B and B owes C: A pays C), next to the person-to-person view.
- **Settle up.** "You owe Maya ₹1,240" → **Pay** opens UPI / PhonePe / Paytm, Venmo / Zelle / Cash App, Revolut / Monzo / Wise / PayPal, or shows a SEPA QR code for euro bank transfers, ordered for the trip's region → **Mark as paid** → Maya taps **Got it**.
- **Trip home and dashboard.** A colourful dashboard with the trip that matters now (countdown, travellers, real planning progress), quick actions, reminders worked out from the group's plans, and recent activity. Each trip opens on an overview with a cover photo (or an illustrated postcard), what's next and a getting-ready checklist.
- **Activity feed.** Updates, photos (private to the trip), places you found and organizer announcements, with emoji reactions and comments; the feed also tells the trip's story by itself (joined, pinned, planned). Everyone picks which notifications they get.
- **Bucket list and polls.** Suggest places and things to do, vote, and turn the favourites into plans (once). Polls for "where should we eat?" with live results; a poll can take one choice or several, and whoever started it (or the organizer) can edit it while it's open.
- **Real places.** Destinations, ideas, plan stops and finds are searched by name or address ("Time Out Market", "Av. 24 de Julho 49") and picked from real places, so they're on the map with directions; the form shows whether a place was found. The map has its own search: fly to a place, then pin it or add it to the bucket list. Search uses OpenStreetMap data through Photon.
- **Dates and times without typing.** Every date and time field has a calendar or clock button (the browser's own picker on the web, the system picker on phones); typing still works.
- **Get ready.** A private packing list, shared group tasks with assignees, and optional light-hearted challenges.
- **Travel passport and memories.** Badges earned from real activity (private unless you share them), and a recap after the trip where you choose what to share.
- **Shared plan.** A day-by-day itinerary (Today / Day 1 / Day 2…): add the museum slot or the dinner booking with a time and place, say Going / Maybe / Not going, comment, see clashes, and get directions. The next day's stops show on the map.
- **Finding dates together.** The organizer picks the days to choose from and how long the trip is; everyone taps the days they can go (twice for maybe) on a calendar that darkens where more people are free. The best stretches show who can and can't make them, and the organizer sets the trip dates from one, even if not everyone can come. A reminder nudges anyone who hasn't answered (at most twice a day).
- **Decisions into plans.** Turn bucket-list ideas into a poll in one step, then add the winner to the plan in two taps (it keeps the idea's address and map point, and goes in once even if two people tap at the same time).
- **Walking route for each day.** The plan measures the day's walk (from the pinned hotel, and back if you like) and suggests a shorter order: booked times stay in time order, sights are fitted where there's time to walk to them, and stops without a map point keep their place. It warns when a booking can't be reached on foot in time. Save the order in a tap (the organizer, or anyone moving only stops they added), walk it in Google Maps, or see it numbered on the trip map. Distances are straight lines between stops with an allowance for streets, so no paid routing service is needed (`src/lib/route.ts`).
- **Cash kitty.** Pool cash with one person for taxis and street food. Put cash in, spend from it, hand it over; Spasso shows what's left and who holds it, and it flows into everyone's balances so leftovers come back on settling up.
- **Works offline.** The web app installs to the home screen and opens without a connection (a service worker keeps the app and recent map tiles; trips, bills and balances are kept on the device). Bills added offline wait on the device and are sent once, exactly once, when you're back online.
- **Accounts.** Sign up with email and password, log in on any device, reset a forgotten password by email. Guests can try it with just a name and save their account later without losing their trips.
- **Ranked polls.** Besides one choice or several, a poll can ask everyone to put the options in order; first choices score most (a Borda count) and the winner goes into the plan as usual.
- **Where to? Compare places.** A ranked poll of places found by search (each keeps its map point), counted by points for every place or by most first choices, as chosen when it starts. Under it, the group's standing and how the winner is worked out, then each place side by side: what people on the trip think getting there, a night and a day cost (the middle of their estimates, in the trip's currency, labelled as guesses and never as prices), the total per person for the trip's length, how that fits the budget, what nobody has estimated yet, who said what and when, and a Wikivoyage guide. The organizer can make the leader the trip's destination, with its map point, time zone and photo (`src/lib/destination-compare.ts`).
- **Ask about this trip.** A trip check worked out on the phone without AI: no destination or dates, empty days to come, nights with no stay booked, overlapping stops, and the budget used up or heading over. It counts only what you can see, says when it was loaded, and links to where each is sorted out (`src/lib/trip-check.ts`). Then a question for the AI (`trip-copilot`), which reads the trip as you, without names, locations, private bookings or documents, and answers with when the trip was read and at most five suggested stops marked "not booked". A suggestion goes into the plan only after you confirm. The AI can't book, pay, message anyone or change the trip.
- **Bookings and documents.** Flights, trains, stays and tickets in one place, with times, places, booking codes and who they're for; attach PDFs or images. Personal ones can be "Only me". "Keep offline" saves a file on the phone (or in the browser) to open with no signal. One tap puts a booking into the plan.
- **Rooms and beds.** Add the flat or hotel and its rooms; everyone picks a bed (or the organizer places people). Split the stay by room (bigger rooms carry more, people sharing a room split it) or by person; it becomes an ordinary bill.
- **Smarter help.** A clashing stop offers the next free time in one tap; the packing list suggests things for the destination's weather (MET Norway's forecast within about nine days, otherwise the season there), the trip's length and how you're travelling; people who still owe after a trip get a gentle reminder (weekly, at most three), and anyone owed money can nudge the group once a day.
- **Plans offline too.** Stops added with no connection wait on the device and are added once when you're back online, like bills.
- **Organizer insights.** Who's on the map (and how fresh), who owes, and who still has polls, plans or dates to answer: only what everyone on the trip can already see.
- **Templates.** Save a trip's plan, ideas, group tasks and your packing list as a private template, and start next year's trip from it at new dates.
- **More ways to pay.** Pix (Brazil) and PromptPay (Thailand) QR codes, alongside UPI, Venmo, SEPA and the rest.
- **Keep sharing on.** On Android, step-by-step help for the phone's maker (Samsung, Xiaomi, OnePlus…) so battery savers don't stop location sharing.
- **Invite friends.** Share your invite link; when a friend signs up and goes on a trip with someone, you both get a month of Pro (up to 6 a year).
- **Trip Fun.** One tile opens a scrapbook of the trip day by day, your own travel passport (countries, cities, milestones), a scavenger hunt with photo proof, trip awards, a soundtrack, the group's food finds and a living timeline of everything that happened.
- **A famous photo of the destination.** Each trip's cover shows a well-known, freely licensed photo of where it's going, from Wikipedia, with the photographer's credit, and the same photo becomes the background of the trip's screens (blurred and tinted, with text kept readable to WCAG AA); the trip theme adds its emoji and colours. The organizer's device finds it once and saves it, so everyone sees the same photo; they can find another or switch back to the illustration. An uploaded cover photo still comes first.
- **Things to do.** The ideas tab shows what to see, do, eat, drink and shop at the destination, from Wikivoyage (CC BY-SA, credited), when someone opens it; one tap adds a place to the bucket list with its map point, hours and price. Big cities' district pages are read too. Only the destination's name goes to Wikivoyage, straight from the app (`src/lib/guide.ts`); nothing is stored on our server.
- **Forward booking emails.** On a trip's Bookings screen, each person gets a private address (`<inbound>+<token>@…`). A confirmation forwarded there is read by the AI (an attached PDF first, else the email's text) and added as a booking only they see, with the PDF as its document, until they tap "Share with the group"; a notification tells them either way. Same monthly AI allowance; 20 emails a person a day. Off until Postmark is set up (see "Forwarded booking emails" below).
- **Add to calendar.** Profile → "Add your trips to your calendar": a private link (`/cal/<token>.ics`) that Google Calendar, Apple Calendar and Outlook subscribe to and refresh every few hours, with each trip's dates, plan stops and bookings (others' private bookings left out). The plan screen offers one trip on its own. The web server builds the file (`scripts/ics.cjs`) from `calendar_feed()`, which signed-out callers may use with a valid token only; replacing the link stops the old one.
- **Trip budget.** The organizer sets the group's budget on the bills tab; everyone sees spent against it, the budget per person and what the money went on. Each bill has a category (stay, getting around, food and drink, activities, shopping, other), guessed from its name until someone picks one. Past the budget, the card says so. Below it, **Spending** (`src/lib/budget-insights.ts`) shows what the group can spend each day to the end, where the pace of the trip so far leads, a bar for each day against the daily budget (tap or hover for details, or show as a list), your share against the budget, and what the stops still to come cost each (other currencies at the rate of the group's latest bill in them, never guessed).
- **Feedback.** Profile → Send feedback: a message and an optional screenshot, with the screen it came from (as a route, no ids), the app version and the device type. The Spasso team reads it on the admin page (below).
- **Themes.** Choose how the app looks: System, Light or Dark, and a colour (Teal, Ocean, Sunset, Forest, Lavender, Midnight or Berry), saved to your account so every device matches. The organizer can give a trip a theme (Beach, Ski, City break, Road trip, Camping or Celebration): it sets the trip's colours and cover art and suggests packing, scavenger-hunt and bucket-list ideas. Every colour passes WCAG AA contrast (`tests/unit/theme.test.ts`).
- **Free + Pro.** Everything is free except the **AI helpers** (Spasso Pro), which share one monthly allowance: **receipt reading** (items, prices, tax and tip filled in), **booking reading** (a confirmation PDF, screenshot or photo becomes a booking to check) **plan drafts** (a day-by-day draft from your bucket list, votes and bookings, for the group to pick from) and **trip questions** ("Ask about this trip"; the trip check on the same screen needs no AI and is free).

One codebase (Expo / React Native) runs on iPhone, Android and the web. Backend is Supabase (Postgres, Auth, Realtime, Storage, Edge Functions).

| Sign in | Invite | Live map | Who had what |
|---|---|---|---|
| ![Sign in](docs/screenshots/sign-in.png) | ![Invite](docs/screenshots/invite.png) | ![Map](docs/screenshots/map.png) | ![Bill editor](docs/screenshots/bill-editor.png) |
| **Join by link** | **Balances** | **Settle up** | **Notifications** |
| ![Join](docs/screenshots/join.png) | ![Balances](docs/screenshots/balances.png) | ![Settle up](docs/screenshots/settle-up.png) | ![Notifications](docs/screenshots/notifications.png) |

<sub>Screenshots from the web build during the end-to-end test. The map background is blank because map tiles were blocked in the test environment.</sub>

---

## How it fits together

```
 iPhone / Android app ─┐                         ┌─ Postgres (tables + Row Level Security)
 (background location) │   Supabase              ├─ Auth (phone SMS via Twilio Verify, email code, Google, Apple)
                       ├──────────────────────── ├─ Realtime (map dots, bills, payments update live)
 Web app (browser) ────┘                         ├─ Storage (receipt photos, private per trip)
                                                 └─ Edge Functions
                                                     ├─ scan-receipt, read-booking, plan-draft ──> Ollama (our own AI server)
                                                     ├─ send-push ────> Expo push (APNs / FCM)
                                                     ├─ email-booking <── Postmark (forwarded booking emails) ──> Ollama
                                                     └─ revenuecat-webhook <── RevenueCat (App Store, Google Play, Stripe)
```

- **Who can see what** is enforced in the database (`supabase/migrations`): only trip members see a trip's people, locations, bills and payments; you can only write your own location while you're sharing and the trip is on; bills are written through `save_bill()`, which checks that all the shares add up and the exchange rate matches.
- **Splitting** happens in `src/lib/split.ts` using whole cents and the largest-remainder method, so shares always add up exactly (100 split three ways is 34/33/33). Balances are netted per pair of people in `src/lib/balances.ts`.
- **Location** (`src/location`): on phones a background task (`expo-location` + `expo-task-manager`) uploads your latest position (only the latest is kept, no history). In browsers, location only updates while the page is open; the app says so and suggests installing.

### Limits worth knowing

- **Browser-only users** share only while the page is open. Browsers don't allow background location.
- **iPhone:** if someone force-quits the app (swipes it away), iOS can stop updates until it's opened again. Friends see "last seen 25 min ago" and the person gets a "tap to resume" reminder (`nudge_stale_sharers()`, every 15 min).
- **Android:** some brands' battery savers (Xiaomi, Samsung, OnePlus…) kill background apps. Ask people to turn off battery optimization for Spasso.

---

## Repository layout

```
src/app/                 Screens (Expo Router). trip/[id]/(tabs) = Map, Bills, Balances, People
src/components/          UI kit, map (native + web), pickers
src/lib/                 split engine, balances, currency, pay links, API, queries
src/location/            background task (native), foreground sharing (web)
src/providers/           auth + location-sharing state
src/purchases/           RevenueCat (Pro)
src/notifications/       push registration (native)
supabase/migrations/     schema, access rules, server functions, scheduled jobs
supabase/functions/      scan-receipt, read-booking, plan-draft, send-push, revenuecat-webhook, email-booking (Deno), main/ router, Dockerfile
supabase/config.toml     auth providers, redirect URLs, function settings
tests/unit/              split / balances / currency / pay links (Vitest)
tests/db/                database + access rules, on a local Postgres
brand.json              the app's name, app ids, link scheme and domain (see Renaming the app)
```

---

## What you need (accounts and keys)

| Resource | What for | Cost (approx., check current pricing) |
|---|---|---|
| Supabase project | Database, login, realtime, storage, functions | Free tier to build; Pro ~$25/month at launch |
| Email sending (SMTP): Gmail app password, Brevo, Resend, Postmark… | Password-reset emails (and email codes / confirmations if turned on) | Free tiers cover early use |
| Twilio account + **Verify** service | SMS login codes | Pay per verification (~$0.05, varies by country) |
| Apple Developer Program | iPhone app, TestFlight, Sign in with Apple, push | $99/year |
| Google Play Console | Android app | $25 one-time |
| Expo account (EAS) | Cloud builds for iOS/Android, push service | Free tier |
| An Ollama server (Railway service `ollama`) | The AI helpers: receipts, bookings, plan drafts | Railway bills by use: about $10 per GB of RAM and $20 per vCPU a month while busy; the model unloads after 5 idle minutes. Optional instead: an Anthropic API key (`AI_PROVIDER=anthropic`) |
| RevenueCat (+ Stripe for web) | Pro subscriptions on App Store, Play, web | Free up to a revenue threshold; store fees 15–30% |
| Google Cloud OAuth client | "Continue with Google" | Free |
| A domain (e.g. tripley.app) | Invite links that open the app | ~$10–20/year |
| Vercel (or any static host) | The web app | Free to start |
| Map tiles | Map | OpenFreeMap is used by default (free, no key); MapTiler optional |

---

## Setup

### 1. Install

```bash
npm install
cp .env.example .env.local   # then fill it in (step 3)
```

### 2. Supabase

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push                     # creates tables, access rules, functions, jobs
npx supabase functions deploy scan-receipt read-booking plan-draft send-push revenuecat-webhook email-booking
npx supabase secrets set OLLAMA_URL=http://your-ollama:11434 REVENUECAT_WEBHOOK_SECRET=... PUSH_WEBHOOK_SECRET=...
```

AI settings (see "AI helpers" below): `OLLAMA_URL`, `OLLAMA_MODEL` (default `qwen3-vl:4b-instruct`), `AI_TIMEOUT_MS` (default 300000), `OLLAMA_NUM_THREAD` (the `ollama` service's vCPUs), `AI_SCAN_MONTHLY_LIMIT` (Pro's monthly allowance, default `60`), `PLAN_DRAFT_MAX_DAYS` (default 5 with Ollama). Other optional settings: `EXPO_ACCESS_TOKEN` (if you turn on Expo push security), `REVENUECAT_ENTITLEMENT_ID` (default `pro`).

In the Supabase dashboard:

1. **Authentication → Providers**
   - **Phone:** enable, SMS provider **Twilio Verify** (Account SID, Auth Token, Verify Service SID).
   - **Email:** enable. In **Email Templates → Magic Link**, include `{{ .Token }}` so people get a 6-digit code.
   - **Google:** client ID + secret from Google Cloud.
   - **Apple:** Services ID (web) and your bundle ID `app.tripley` (native) as client IDs, plus the secret key.
   - Turn on **manual identity linking** if you want people to add email/Google to a phone account.
2. **Authentication → URL configuration:** Site URL `https://YOUR_DOMAIN`, redirect URLs `tripley://**` and `https://YOUR_DOMAIN/**`.
3. **Push notifications:** nothing to set up in the dashboard. A trigger (migration `20261207000000_push_delivery.sql`) asks `send-push` for each new notification through `pg_net`, at the address in `PUSH_FUNCTION_URL` (set on the service that runs the migrations; see "Push notifications" below). A dashboard webhook with `x-webhook-secret: <PUSH_WEBHOOK_SECRET>` still works instead.
4. **Database → Extensions:** make sure `pg_cron` is enabled (the migration schedules the stale-location reminder and the location clean-up when it is).

`supabase/config.toml` has the same auth settings for `supabase config push` / local development.

### 3. App configuration (`.env.local`)

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API (publishable key) |
| `EXPO_PUBLIC_APP_DOMAIN` | Your domain, e.g. `tripley.app` (invite links: `https://<domain>/join/<code>`) |
| `EXPO_PUBLIC_MAP_STYLE_URL` | Optional; defaults to OpenFreeMap |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `_ANDROID_KEY` / `_WEB_KEY` | RevenueCat public SDK keys |
| `TRIPLEY_BUNDLE_ID` | Overrides the app id from `brand.json` (`app.tripley` today) for one build |
| `EAS_PROJECT_ID`, `EAS_PROJECT_SLUG` | The Expo project for phone builds, updates and push. Default: `@yashik1/claude-tirpley` (set in `app.config.ts`); set both to use another project |

### 4. Run it

```bash
npx expo start --web          # web app at http://localhost:8081
```

Phones need a **development build** (background location, maps and in-app purchases don't run in Expo Go):

```bash
npx eas-cli@latest init
npx eas-cli@latest build --profile development --platform ios
npx eas-cli@latest build --profile development --platform android
npx expo start --dev-client
```

### 5. Pro (RevenueCat)

1. Create products in App Store Connect and Google Play (e.g. monthly `tripley_pro_monthly`), and a Stripe product for web (RevenueCat Web Billing).
2. In RevenueCat: entitlement **`pro`**, an offering containing those packages, and the public SDK keys above.
3. **Integrations → Webhooks:** URL `https://YOUR_PROJECT.supabase.co/functions/v1/revenuecat-webhook`, Authorization header `Bearer <REVENUECAT_WEBHOOK_SECRET>`.

The app logs in to RevenueCat with the Supabase user id; the webhook keeps `accounts.plan` in sync and the AI functions check it (Pro gets the bigger AI allowance).

### 6. Links that open the app

On the `web` service set `ANDROID_CERT_SHA256` (the app signing key's SHA-256 fingerprint: Play Console → Test and release → App integrity → App signing; add the upload key's too, comma-separated, for builds you install yourself) and, for iPhone, `APPLE_TEAM_ID`. The web server then answers `/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` with the ids from `brand.json` (a 404 until they're set). Deploy the web app to your domain and set `EXPO_PUBLIC_APP_DOMAIN`. Invite links then open the app when it's installed, and the website otherwise.

### 7. Deploy the web app

`vercel.json` is included: import the repo in Vercel, add the `EXPO_PUBLIC_*` variables, deploy, and point your domain at it. Or host everything on Railway (next section).

---

## Hosting on Railway (current live setup)

Spasso runs in the Railway project **tripley**: the open-source Supabase stack plus the website, all in one project.

- Website: https://web-production-f080e3.up.railway.app
- API: https://supabase-production-4a6b.up.railway.app

| Service | What it is |
|---|---|
| `db` | Postgres (Supabase image) with a volume |
| `auth`, `rest`, `realtime`, `storage`, `meta` | Supabase's sign-in, REST API, live updates, file storage (volume), dashboard backend |
| `functions` | This repo's edge functions on Supabase's edge runtime, built from `supabase/functions/Dockerfile` (Dockerfile path and watch pattern `supabase/functions/**` set on the service; healthcheck `/_internal/health`). Keys: `SUPABASE_ANON_KEY` references the website's public key (`${{web.EXPO_PUBLIC_SUPABASE_ANON_KEY}}`); the service token is signed in memory from `JWT_SECRET` (`_shared/keys.ts`), as are sign-in checks |
| `ollama` | The AI model server, built from `ollama/Dockerfile` (watch pattern `ollama/**`, healthcheck `/api/version`, variable `PORT=11434` so the healthcheck finds it); private network only, model on a volume at `/root/.ollama` |
| `backup` | The nightly database backup, a cron job built from `backup/Dockerfile` (see Backups below) |
| `studio` | The Supabase dashboard |
| `supabase` | Gateway: the public API URL (`https://supabase-production-….up.railway.app`), and Studio behind a login |
| `web` | This repo: built with `npm run export:web` (copies the map worker into `public/`, runs `expo export --platform web`, then lists every file for the service worker with `scripts/precache-manifest.cjs`), served by `scripts/serve-web.cjs` |

**How a deploy works.** Pushing to the deployed branch rebuilds `web`. Before the new version goes live, Railway runs the pre-deploy command `node scripts/migrate.cjs`. It applies any new file in `supabase/migrations/` once, recorded in `supabase_migrations.schema_migrations` (the Supabase CLI's table). If a migration fails, the deploy stops and the old version keeps running.

**`web` variables:**

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgresql://postgres:${{db.POSTGRES_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres` (server-side, migrations only) |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://${{supabase.RAILWAY_PUBLIC_DOMAIN}}` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Public anon key, printed in the `supabase` gateway's deploy logs |
| `EXPO_PUBLIC_AUTH_METHODS` | `password,guest` |
| `EXPO_PUBLIC_APP_DOMAIN` | `${{RAILWAY_PUBLIC_DOMAIN}}` |
| `EXPO_PUBLIC_EMAIL_SENDING` | Not set (off) until SMTP works on `auth` (below); then `on` |
| `EXPO_PUBLIC_GEOCODER_URL` | Not set: address search uses the free public Photon server. Set it to your own Photon server if you outgrow it |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | Not set yet. The public contact address for the Privacy Policy and Terms; add it, then redeploy `web` |
| `NODE_ENV` | `production` |

**`auth` variables:**

| Variable | Value |
|---|---|
| `GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED` | `true` (guests) |
| `GOTRUE_EXTERNAL_EMAIL_ENABLED` | `true` (email + password accounts) |
| `GOTRUE_DISABLE_SIGNUP` | `false` |
| `GOTRUE_PASSWORD_MIN_LENGTH` | `8` |
| `GOTRUE_MAILER_AUTOCONFIRM` | `true` for now: accounts work without confirming the email. Set `false` once SMTP works to require confirmation |
| `GOTRUE_MAILER_URLPATHS_RECOVERY` | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}/reset-password`: the reset email links straight to the website with a one-time token, so it works on any device |
| `GOTRUE_MAILER_SUBJECTS_RECOVERY` | `Reset your Spasso password` |
| `GOTRUE_SMTP_SENDER_NAME` | `Spasso` |
| `GOTRUE_SITE_URL` | The `web` URL |
| `GOTRUE_URI_ALLOW_LIST` | `https://<web>/**,tripley://**,http://localhost:8081/**` |

**Password-reset emails need SMTP.** Until `GOTRUE_SMTP_HOST` is set, the auth server accepts reset requests but sends nothing (its log says "Noop mail client being used"). So the app only offers a reset email when the `web` service has `EXPO_PUBLIC_EMAIL_SENDING=on`; without it, "Forgot password?" explains what people can do instead (change it from Profile on a device where they're still logged in, or contact you), and email-code sign-in stays hidden. To turn email on, add these to the `auth` service (put the password in yourself; it's a secret), then set `EXPO_PUBLIC_EMAIL_SENDING=on` on `web` and redeploy it, then try "Forgot password?" yourself:

| Variable | Gmail (app password) | Brevo |
|---|---|---|
| `GOTRUE_SMTP_HOST` | `smtp.gmail.com` | `smtp-relay.brevo.com` |
| `GOTRUE_SMTP_PORT` | `587` | `587` |
| `GOTRUE_SMTP_USER` | your Gmail address | your Brevo SMTP login |
| `GOTRUE_SMTP_PASS` | a 16-character app password (Google Account → Security → 2-Step Verification → App passwords) | your Brevo SMTP key |
| `GOTRUE_SMTP_ADMIN_EMAIL` | the same Gmail address (the "from" address) | a sender address verified in Brevo |

To add phone sign-in later, set the `GOTRUE_EXTERNAL_PHONE_ENABLED` and `GOTRUE_SMS_*` (Twilio Verify) variables there, then add `phone` to `EXPO_PUBLIC_AUTH_METHODS`.

**Studio (database dashboard).** Open the `supabase` gateway URL and log in as `supabase` with `DASHBOARD_PASSWORD`, which is in that service's variables in Railway.

**Cost.** Usage-based on Railway's Hobby plan. With all nine Supabase services the template's author estimates $20–40/month; light use is usually lower. Check *Usage* in the Railway dashboard.

**Backups.** Self-hosted means backups are on you. Railway volume backups can be enabled on the `db` volume.

**Checked live (8 Nov 2026).** A one-off script ran inside the Railway project against the public URLs, the way the app calls them, then deleted its test data:

- guest sign-up and name
- creating a trip, previewing the invite and joining by code
- sharing locations, with live map updates over realtime
- an itemized bill with tax, and a bill whose shares don't add up being rejected
- marking a payment as paid and confirming it, with notifications
- a stranger seeing no trip, map, bills or receipt photos
- CORS from the website
- `/` and `/join/<code>` serving the app

All 23 checks passed.

### Backups

Every night at 03:17 UTC the `backup` service (a Railway cron job, `scripts/backup.cjs`) dumps the whole database with `pg_dump` (custom format, compressed), checks the file reads back with `pg_restore --list`, uploads it to the Railway bucket `backups` as `db/tripley-<UTC time>.dump`, checks the upload's size, and only then deletes backups older than 14 days. It never deletes the newest one. A failure exits non-zero, so the run shows as failed in Railway, and nothing is deleted.

- **Uploaded files too (since 2 December 2026).** After the dump, the same run copies stored files (photos, receipts, documents, feedback screenshots) from Supabase Storage's S3 endpoint into the same bucket (`scripts/backup-files.cjs`):
  - **What's copied:** only new or changed files (by ETag), to `files/objects/<bucket>/<path>`, with `files/manifest.json` recording each file's SHA-256.
  - **Deleted files:** a deleted file's copy is kept 14 days, then removed, so a deleted account's files leave backups within 14 days (the Privacy Policy says so).
  - **Checked every run:** each run compares a random sample of 10 copies byte for byte with the originals, and fails if one differs.
  - **Why not Railway's volume backups:** they need a Pro workspace.
- **Settings:**
  - **Database dump:** `DATABASE_URL` (as on `web`), plus `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`. These are references to the bucket's own variables, such as `${{backups.ACCESS_KEY_ID}}`, so they follow a key reset.
  - **Files:** `STORAGE_S3_ENDPOINT` (`http://${{storage.RAILWAY_PRIVATE_DOMAIN}}:${{storage.PORT}}/s3`), `STORAGE_S3_REGION` (`${{storage.REGION}}`), `STORAGE_S3_ACCESS_KEY_ID` (`${{storage.S3_PROTOCOL_ACCESS_KEY_ID}}`) `STORAGE_S3_SECRET_ACCESS_KEY` (`${{storage.S3_PROTOCOL_ACCESS_KEY_SECRET}}`) and `STORAGE_S3_PUBLIC_URL` (`${{storage.STORAGE_PUBLIC_URL}}`: Storage checks S3 signatures against its public address's host when it has one, even for requests on the private network). Without them, the run backs up the database only and logs `files_skipped`.
  - **Retention:** `BACKUP_KEEP_DAYS` (14).
  - **The service:** cron `17 3 * * *`, restart policy never, watch patterns `backup/**`, `scripts/backup.cjs`, `scripts/backup-files.cjs`, `scripts/s3.cjs`.
- **Tested:**
  - **Database:** `tests/db/backup.test.ts` runs the job against a local database and a stand-in bucket, then restores the dump into an empty database and checks the data, access rules and functions match.
  - **Files:** `tests/unit/backup-files.test.ts` covers copying, keeping deleted files 14 days, catching a damaged copy, and restoring missing or damaged files.

**Restoring.** Download the backup from the bucket (Railway → `backups` → the file, or any S3 tool with the bucket's keys), then:

1. Try it on a copy first: `createdb restore_check` on a local Postgres 17 with Supabase's roles (`npx supabase start` gives you one), then `pg_restore --no-owner --dbname=restore_check tripley-….dump`.
2. To put production back, stop `web`, `auth`, `rest`, `realtime`, `storage` and `functions` (so nothing writes), then restore into the `db` service with the database URL from `web`: `pg_restore --clean --if-exists --dbname="$DATABASE_URL" tripley-….dump`. Start the services again and open the app.
3. Then the files: from a copy of the repository, with the `backup` service's settings (`railway run --service backup`), run `node scripts/backup-files.cjs restore --dry-run` to see how many files would come back, then without `--dry-run`. It copies back every saved file that's missing or different, and leaves good ones alone. Add `--bucket trip-photos` to restore one bucket only.
4. Anything written after the backup's time is lost, so say so to the people on the affected trips.

Accounts were checked the same way after they launched (21 of 21 passed): signing up and logging in with email and password, the 8-character minimum, duplicate emails and wrong passwords refused, a guest saving their account and logging in elsewhere as the same account, reset requests (with no hint whether an email has an account), and the reset link the email contains, which opens `/reset-password` on the website, works once and sets a new password.

---

## Testing

**CI.** `.github/workflows/ci.yml` runs on every push to the deployed branch and every pull request: typecheck, lint, `npm audit` (fails on high or critical), unit and database tests, the web build, the iPhone and Android JavaScript bundles, native project generation (it also checks unused permissions stay removed), Expo's health check, and then every browser suite against a local Supabase (`tests/e2e/supabase/config.toml`) with the migrations applied the way production applies them. In Railway, turn on **Wait for CI** for the `web` service so a failing run stops the deploy.

**Every deploy checks access.** After the migrations, `scripts/migrate.cjs` compares who can call which database functions with `supabase/expected-privileges.json` (the same list the database tests use) and checks the receipt, trip-photo, document and feedback buckets are private. If signed-out visitors could call anything but the invite preview and the calendar feed (it needs a valid private link), or a private bucket became public, the deploy stops and the old version keeps running. CI also scans for secrets with gitleaks (`.gitleaks.toml`).

**Sign-in on phones is in secure storage.** The session is kept in the iPhone Keychain or Android Keystore (`src/lib/session-storage.ts`), split into small pieces, readable after the phone's first unlock so background location keeps working when it's locked, and moved across automatically from the old plain storage. This needs a new phone build. Browsers keep it in the site's local storage.

**Native apps.** CI proves the app's code bundles for iPhone and Android and that the native projects generate, but not that they compile, install or run. That needs EAS and your accounts:

1. `npx eas-cli@latest login`. The app is linked to the Expo project `@yashik1/claude-tirpley` in `app.config.ts`. Its preview environment on expo.dev needs the same `EXPO_PUBLIC_*` values as the Railway `web` service.
2. `npx eas-cli@latest build --profile development --platform all` and install the builds on a real iPhone and Android phone.
3. Check on each: sign-in, the live map with the app closed (background location), notifications, photo upload, the date and time pickers, deleting an account.
4. Store builds: `--profile production`, then `npx eas-cli@latest submit`. Apple needs a paid developer account; Google Play a developer account.
5. Phone updates without a new build. Each build listens on its profile's channel (`development`, `preview` or `production`). Once a phone has a build that includes `expo-updates`, publish JavaScript and design changes to it with, for example:

   ```bash
   npx eas-cli@latest update --channel preview --environment preview --message "What changed"
   ```

   The app downloads the update when it opens and shows it the next time it opens. An update only reaches builds with the same native code (`runtimeVersion` uses the fingerprint policy): after a new native module or a native setting change, the phones need a new build instead.

```bash
npm test                 # split engine, balances, currency, pay links (Vitest)
npm run test:db          # schema + access rules + server functions on a local Postgres 16
npm run functions:check  # type-check the edge functions with Deno
npm run typecheck        # type-check the app
npm run export:web       # production web build into dist/
```

`npm run test:db` needs the Postgres 16 server binaries (`/usr/lib/postgresql/16/bin`, or set `PGBIN`). It starts a throwaway database, loads a small stand-in for Supabase's `auth`/`storage` schemas (`tests/db/supabase-stub.sql`) and the real migrations, then acts as different users.

The interactive features are tested in `tests/db/{engagement,bucket-polls,preparation,passport}.test.ts` and end to end in `tests/e2e/engagement.cjs` (`npm run test:e2e:engagement`); see [docs/INTERACTIVE_REDESIGN.md](docs/INTERACTIVE_REDESIGN.md) for the redesign report and before/after screenshots.

Security and money-integrity checks (two-connection race tests for the cash kitty, the AI scan quota and the subscription webhook; who can call which function; storage and location rules) are in `tests/db/security.test.ts`; the itinerary's rules in `tests/db/itinerary.test.ts`. See [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) for the review, results and deployment steps.

### End-to-end test (three people, three browsers)

`tests/e2e/trip-flow.cjs` drives the whole story against the web app and a local Supabase:

1. Maya signs up with her phone number and creates a trip in INR.
2. Sam opens the invite link signed out, signs up, and lands back on the invite to join.
3. Priya joins from the same link as a guest, with just her name.
4. Maya invites Lee by phone number, and Lee accepts in the app.
5. All four choose to share location (Whole trip, on the map), and Maya's map shows all four.
6. Maya adds a dinner bill (pizza for everyone, beer for Sam, tax). The preview shows Sam owes ₹1,636.36.
7. Sam taps Pay → Mark as paid.
8. Maya taps Got it. Maya is still owed ₹1,309.09 by Lee and Priya.
9. Sam is notified that Maya confirmed.

To run it locally:

1. In `supabase/config.toml`, add test phone numbers so no SMS is sent:
   ```toml
   [auth.sms.test_otp]
   15550000001 = "123456"
   15550000002 = "123456"
   15550000003 = "123456"
   ```
   Then set dummy Twilio values (`TWILIO_ACCOUNT_SID`, `TWILIO_VERIFY_SERVICE_SID`, `SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN`) in your shell.
2. Run `npx supabase start`.
3. Run `npx expo start --web` with `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and the local publishable key.
4. Run `npm run test:e2e`. The test signs up fixed phone numbers, so delete those users (and their trips) before running it again.

`tests/e2e/roadmap.cjs` (`npm run test:e2e:roadmap`, same build as the accounts test) follows three people in Rome: pinning the hotel and an arrival alert when one of them gets there; the friend finder; a dinner split only between the two who were nearby; a dollar bill with the rate locked; a cash kitty (cash in, spending, handing over); a SEPA QR code; and a bill saved offline, the app reopened with no connection, then synced exactly once.

`tests/e2e/plan.cjs` (`npm run test:e2e:plan`, same build) covers the shared plan: two people add stops, see a clash, answer Going, comment (and the other is notified), see a stop on the map, and reopen the plan offline.

Every browser suite fails if the site's Content-Security-Policy blocks anything.

`tests/e2e/route.cjs` (`npm run test:e2e:route`, same build) plans a zig-zag day from a pinned hotel, checks the suggested order keeps the bookings in time and fits sights after lunch, saves it, sees the tight-connection warning, opens the walk in Google Maps and shows it numbered on the map. Unit tests: `tests/unit/route.test.ts`; who may save an order: `tests/db/reorder-day.test.ts`.

`tests/e2e/places-polls.cjs` (`npm run test:e2e:places-polls`, same build) covers address search (a trip destination, a bucket-list idea, a plan stop and a feed find, each found on the map), the calendar and clock pickers, searching the map and pinning a result, and polls with several choices that the organizer edits. The search server is replaced by canned answers in its format. Database rules: `tests/db/polls-edit.test.ts`.

`tests/e2e/delete-account.cjs` (`npm run test:e2e:delete-account`, same build) deletes a real account: the organizer of a shared trip, with a photo post and a bill, deletes from her profile. Her login stops working, her post and photo are gone, the other member becomes the organizer and still owes his share, and the same email can sign up again as a new account. A guest deletes too. The database rules are in `tests/db/account-deletion.test.ts`.

`tests/e2e/legal.cjs` (`npm run test:e2e:legal`, same build) checks the Privacy Policy and Terms pages: reachable from the home page, log-in, sign-up and profile, by direct link, and readable on a phone-sized screen.

`tests/e2e/accounts.cjs` (`npm run test:e2e:accounts`) covers accounts against a web build with `EXPO_PUBLIC_AUTH_METHODS=password,guest`: the landing page; sign up; log out and back in; forgot password, with the reset link (read from the local mail catcher on :54324) opened in a different browser; a guest saving their account and logging in elsewhere with their trip intact; signing up from an invite; a duplicate email; and one browser used by two accounts in turn, with nothing of the first left on the device.

---

## Renaming the app

The name, the Android package, the iOS bundle id, the link scheme and the domain are all in `brand.json`. `app.config.ts`, the web server's app-link files and the app's own code read it from there. To rename (the app id can't change once it's in a store, so do this before the first Play upload):

```bash
node scripts/rename.cjs --name Kawan --domain joinkawan.com --package com.joinkawan.app
```

That lists what would change. Add `--write` to do it: it updates `brand.json` and the name in the app's wording, the edge functions, the docs and the tests (the word on its own, not inside code names, paths or links). It leaves alone the database migrations (applied once, never edited: a later migration can change a message), storage keys on people's devices (`tripley.cache…`: renaming them would drop their offline copy) and the Railway service names. Then:

1. `npx tsc --noEmit`, `npx expo lint` and `npm test`, and read the diff.
2. Replace the icons in `assets/images/` and `public/icons/` if the look changes.
3. Point the new domain at the `web` service, set `EXPO_PUBLIC_APP_DOMAIN` and the auth site URL to it, and redeploy.
4. Build again (`npx eas-cli@latest build`): the new package is a new app to the stores.

## Google Play

- `eas.json`: `production` builds an app bundle (AAB) for Play, `preview` an APK to install directly; `submit.production` sends builds to the closed-testing track as drafts.
- `docs/PLAY_CLOSED_TEST.md`: the first upload, the 12-tester, 14-day closed test, and app content.
- `docs/PLAY_DATA_SAFETY.md`: the Data safety form, question by question.
- `docs/PLAY_BACKGROUND_LOCATION.md`: the background-location declaration and demo video.
- Account deletion URL: `https://<your domain>/account-deletion` (public, no sign-in).

## App store notes

Both stores review background location. Suggested wording for the review notes / Play declaration:

> Spasso shows the live location of friends who are on a trip together. Location is off until the user turns it on for a trip, for 1 hour, until tonight or the whole trip; it is shared only with members of that trip, only while the trip is active, and can be stopped at any time from the map. The app needs background location so friends can still see each other when the phone is locked or the app is closed. Only the latest position is stored. It is deleted as soon as the organizer ends the trip, or automatically within 3 days of the trip's end date.

Google Play also asks for a short video showing the in-app explanation and permission prompt (Map tab → "Turn on location").

**Privacy Policy and Terms.** Both are in the app at `/privacy` and `/terms` (text in `src/lib/legal.ts`), linked from the home page, log-in, sign-up, the join page, the Pro screen and the profile. Use `https://<your domain>/privacy` as the privacy policy URL in both store listings. They describe what the app does today; if you change what is collected or how long it is kept, change the text too (`tests/unit/legal.test.ts` checks the retention periods against the migrations). They are a plain-language draft, not legal advice: have a lawyer review them before a public launch.

**Account deletion.** Both stores require it, and it is in the app: Profile → Delete account (`src/app/delete-account.tsx`, migration `20261117000000_account_deletion.sql`). The screen first shows what will happen, then asks the person to type DELETE.

- Trips nobody else is on are deleted. Shared trips stay: the person leaves, and if they organized one, the longest-standing other member becomes the organizer and is told.
- Their posts, comments, photos, packing lists, location and sign-in record are deleted. Photos are removed through the Storage API first, so the files themselves go; the database refuses to delete the account while any remain.
- Bills, payments, plans, ideas and polls stay in shared trips so balances still add up. They show as "Former member", backed by an empty placeholder profile.
- It does not cancel a Spasso Pro subscription (the screen says so), and a debt to or from the person can no longer be marked as paid from their side.

For Google Play's "account deletion URL", link to `https://<your domain>/account-deletion`: a public page with the steps and what is deleted or kept (`src/app/account-deletion.tsx`).

Still needed before submitting to the stores:

- A public contact address: set `EXPO_PUBLIC_SUPPORT_EMAIL` and redeploy.

## Push notifications

Every row in `public.notifications` (arrivals, payments, comments, reminders…, already filtered by each person's notification settings) becomes a push:

1. A trigger asks the `functions` service over Railway's private network, with the notification's id only (`pg_net`, so the insert never waits). The address is `PUSH_FUNCTION_URL` on `web` (`http://${{functions.RAILWAY_PRIVATE_DOMAIN}}:${{functions.PORT}}/send-push`); each deploy copies it into `public.push_settings` and logs it.
2. `send-push` claims the notification (`claim_notification_push()`: once, within an hour) and sends it through Expo's push service to the person's phones. Tokens of uninstalled apps are forgotten. A call naming anything else does nothing, so the function needs no secret.

On the phone side:

- **Android (FCM):** create a Firebase project, add an Android app with the package from `brand.json`, and download `google-services.json`. Upload it to EAS as a file variable named `GOOGLE_SERVICES_JSON` (`npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment production`), and upload the FCM v1 service account key in `npx eas-cli@latest credentials` (Android → Push Notifications). Keep both files out of git (`.gitignore` has them).
- **iPhone:** EAS sets up the push key when you build, once iPhone is on the plan.
- **Web:** no push; the in-app notifications list shows everything.

## Crash reports and usage analytics

Both are off until their key is set, and both are small clients of our own rather than the vendors' SDKs: no native module, the same code on Android, iPhone and the web, and only what's listed below ever leaves the device.

**Crash reports (Sentry), always on once set up.** `src/lib/crash-reporting.ts` catches uncaught errors, rejected promises and screens that fail to draw (the root `ErrorBoundary`, which also offers "Try again"), and posts each to Sentry's envelope endpoint (`supabase/functions/_shared/crash.ts`). A report has the error's type, message and stack, the release, the platform and the screen as a route pattern. `scrub()` removes emails, phone numbers, map points, tokens and query strings first; there's no user, no request and no breadcrumbs. At most 10 a session, one per message a minute. The edge functions' router reports a function that fails or answers 5xx (name and status only).
- App and web: `EXPO_PUBLIC_SENTRY_DSN` on `web` (and in EAS for app builds); the web server allows its host automatically.
- Functions: `SENTRY_DSN` on `functions`.
- Native crashes outside JavaScript aren't caught by this; Google Play's Android vitals shows those.

**Usage analytics (PostHog), only with a yes.** The home screen asks once ("Help improve Spasso?"); Profile has the switch. With a yes, `src/lib/analytics.ts` sends screen route patterns (`/trip/[id]/map`) and six named events (`trip_created`, `bill_saved`, `stop_added`, `poll_created`, `feedback_sent`, `invite_shared`) to PostHog's batch endpoint, under a random id made for this install, never the account. Events ask PostHog not to make person profiles or look up location from the IP. A no deletes the id and anything not sent.
- `EXPO_PUBLIC_POSTHOG_KEY` (the project's public `phc_…` key) and optionally `EXPO_PUBLIC_POSTHOG_HOST` (default `https://eu.i.posthog.com`). In PostHog's project settings, turn on "Discard client IP data" too.

The Privacy Policy describes each only in builds where it's switched on (`CRASH_REPORTS_ON`, `ANALYTICS_ON` in `src/lib/legal.ts`). Update the Play Data safety form the same day (`docs/PLAY_DATA_SAFETY.md`).

## Feedback and the admin page

People send feedback from Profile → Send feedback (`src/app/feedback.tsx`, migration `20261206000000_feedback_admin.sql`). It goes into `public.feedback`, at most ten a day each; screenshots go into the private `feedback` bucket, in the sender's own folder. Both are deleted with the account.

The admin page (`/admin`, linked from the profile for admins only) shows:

- **The payments milestone:** how many groups the team doesn't know are on a real trip, out of 50. A real trip has started, has 3 or more members, and 5 or more bills dated within it or plan stops on its days. Trips an admin is on are shown apart and don't count.
- People, trips and feedback this week.
- The feedback, newest first, with who sent it, where from, and the screenshot on request (a link that expires after 10 minutes).

Nobody can make themselves an admin. To add one, run this on the production database (Railway → `db` → Data, or `psql` with the database URL):

```sql
insert into public.app_admins (user_id) select id from auth.users where email = 'you@example.com';
```

Remove one with `delete from public.app_admins where user_id = '…';`. The admin page's data is never saved in the device's offline copy.

## AI helpers

Receipt reading, booking reading, plan drafts and trip questions run on **our own Ollama server** (Railway service `ollama`, private network only), so photos and documents never go to an outside AI company.

- **Model:** `qwen3-vl:4b-instruct`, an open vision model (reads photos and text) of about 3.3 GB, kept on the `ollama` volume. Its start command downloads it if it's missing. Change it with `OLLAMA_MODEL` on `functions` (and the pull in `ollama`'s start command).
- **Speed** (measured live on the 8-vCPU `ollama` service, 22 November 2026): a booking PDF 12 s; a 3-day plan draft 80 s; a receipt photo about 50 s once the model is loaded, plus about 40 s to load it after 5 idle minutes. Generation runs at 15–25 tokens a second. The functions answer within 8 seconds either way: with the result, or `202 {"status":"working"}` while the model carries on in the background (`EdgeRuntime.waitUntil`). The app then checks `ai_request_status()` every 3 seconds until it's done, and shows "This can take a minute or two". A PDF booking is read as text (`unpdf`); a scanned PDF needs a screenshot instead. Plan drafts cover at most 5 days at a time (days with nothing planned first).
- **Who can use them:** the `ai_helpers` row of `trip_feature_catalog`. Today it says free: everyone gets 15 a month, Pro gets 60. To make them Pro-only again:
  ```sql
  update public.trip_feature_catalog set minimum_plan = 'pro' where feature_key = 'ai_helpers';
  ```
  `enabled = false` turns them off for everyone. The app reads the same row, so its buttons follow.
- **Switches on `functions`:** `AI_PROVIDER` (`ollama`, or `anthropic` for Claude with `ANTHROPIC_API_KEY`), `OLLAMA_URL` (`http://ollama.railway.internal:11434`), `OLLAMA_MODEL`, `OLLAMA_NUM_THREAD` (set it to `ollama`'s vCPUs, 8 today: Ollama otherwise counts the whole host's cores and runs far too many threads), `OLLAMA_NUM_CTX` (6144), `AI_TIMEOUT_MS` (300000), `AI_INLINE_WAIT_MS` (8000), `PLAN_DRAFT_MAX_DAYS`.
- **Cost** (measured; Railway bills about $10 per GB of memory and $20 per vCPU a month, by use): idle, `ollama` uses about 0.13 GB and no CPU, roughly $1.30 a month. Its start script drops the kernel's cached copy of the model file, which Railway would otherwise count as about 3.3 GB in use. After a request the model stays loaded for 5 minutes (about 5 GB, nearer 8 GB while it loads), so each burst of use costs roughly 1–2 cents. The model volume holds 3.4 GB.

## Forwarded booking emails

Email comes in through **Postmark inbound** (free developer plan: 100 emails a month, inbound included), so no mail server or domain is needed. Postmark keeps each email for 45 days by default.

1. Create a Postmark account and a server. Its **Default Inbound Stream** shows the inbound address, like `abc123…@inbound.postmarkapp.com`.
2. Make a long random password and set it on the `functions` service as `INBOUND_WEBHOOK_SECRET` (a sealed Railway variable).
3. In the inbound stream's settings, set the webhook URL to
   `https://postmark:<INBOUND_WEBHOOK_SECRET>@<supabase api domain>/functions/v1/email-booking`
   (Postmark sends the user and password as HTTP basic auth). Use **Check** to send a test: it answers 200 `{"status":"ignored"}` because the test has no address token.
4. Set `EXPO_PUBLIC_INBOUND_ADDRESS` on `web` to the inbound address and redeploy, so the app shows "Forward booking emails" and the Privacy Policy lists Postmark.
5. Update the Play data safety form (Messages → Emails, see `docs/PLAY_DATA_SAFETY.md`).

How it works (`supabase/functions/_shared/email-booking.ts`, migration `20261210000000_email_bookings.sql`): Postmark passes the part after `+` as `MailboxHash` (26 lowercase base32 characters, 128 random bits, so Postmark's own 32-character address stays within email's 64 before the @; addresses made before December 2026 have 24 hex and keep working, `20261222000200_inbox_token_fit.sql`); `email_inbox_claim()` finds whose address it is (still on the trip, trip not over, under `EMAIL_DAILY_LIMIT` (20) a day, and not the same email again). The function reserves one AI read, answers Postmark 200 straight away, then reads in the background and calls `save_email_booking()`, or gives the read back and calls `email_booking_failed()`, which notifies the person. Anything Postmark should stop retrying gets a 200 or 403. Logs never include the email, its addresses or the booking. Later, with your own domain, point its MX at Postmark and change `EXPO_PUBLIC_INBOUND_ADDRESS` to `trips@<domain>`; nothing else changes.

## Development checks

Install the locked dependencies with `npm ci`, then run:

- `npm run typecheck` — application TypeScript.
- `npm run lint` — ESLint 9 from Expo's compatible toolchain (the newer root ESLint API is not compatible with Expo's current React rules).
- `npm test` — unit tests.
- `npm run test:db` — database tests (requires the local PostgreSQL test setup).
- `npm run export:web` — production web export.

The CI workflow also checks Deno edge functions, browser journeys, security advisories, secret scanning, native bundles and Expo project generation.

## Production checklist (November 2026)

These need your accounts or a decision; the code is ready for them.

1. **AI model choice.** The AI helpers run on our own Ollama server with a small vision model. If its readings aren't good enough, try a bigger model (`OLLAMA_MODEL=qwen3-vl:8b-instruct`, about 6 GB more memory on `ollama`) or switch to Claude (`AI_PROVIDER=anthropic` plus `ANTHROPIC_API_KEY` on `functions`; update the privacy policy in `src/lib/legal.ts` first).
2. **Password length.** `GOTRUE_PASSWORD_MIN_LENGTH` is set on the `auth` service; check in Railway that it's at least 8 (the app asks for 8).
3. **Email.** With SMTP set (see above), turn on email confirmation (`GOTRUE_MAILER_AUTOCONFIRM=false`) and `EXPO_PUBLIC_EMAIL_SENDING=on`.
4. **Weather licence.** Packing suggestions use MET Norway's Locationforecast: free, commercial use allowed, under CC BY 4.0 (the packing list shows the credit "Weather data from MET Norway"). Their terms ask apps to identify themselves: the phone app sends `Spasso/1.0 (https://<EXPO_PUBLIC_APP_DOMAIN>)` as its User-Agent; browsers can't set one and send the web app's address as the Origin. A trip more than nine days away asks nothing and goes by the season there. `EXPO_PUBLIC_WEATHER_URL` points it at a mirror (the web server allows that host automatically).
5. **Wait for CI.** In Railway, web service → Settings → enable "Wait for CI" so a red build never deploys.
6. **Phones.** New native modules since the last store build (expo-secure-store, expo-file-system): make a new build with EAS (`npx eas-cli@latest build`).
7. **Store listings.** Copy and the data-safety answers are drafted in `docs/STORE_LISTING.md`.
