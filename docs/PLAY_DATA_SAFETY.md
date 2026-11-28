# Google Play: Data safety answers

For Play Console → Policy → App content → Data safety. They follow the Privacy Policy (`src/lib/legal.ts`): change both together. Last checked against the app on 23 November 2026.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data collected by your app encrypted in transit? | Yes (HTTPS only; the web server sends HSTS) |
| Do you provide a way for users to request that their data is deleted? | Yes: in the app (Profile → Delete account) and at `https://<your domain>/account-deletion` |
| Delete account URL | `https://<your domain>/account-deletion` |

"Shared" in Play's sense means sent to another company for its own use. Tripley's service providers (Railway hosting, Expo push delivery, RevenueCat) process data on Tripley's behalf, which Play doesn't count as sharing. Map tiles, place search, weather and exchange rates receive no personal data (only an area of the map, a search, a rounded map point or a currency).

"Share this trip" (28 November 2026) makes a public link and picture that the person posts themselves. Play doesn't count data a user chooses to make public as "Shared", so the answers below don't change. The public page shows only what its maker picks (no names, locations, money, bookings or documents) and only photos they added themselves.

## Data types

| Play category → type | Collected | Shared | Optional? | Why | Notes |
|---|---|---|---|---|---|
| Location → Precise location | Yes | No | Optional (off until you turn it on, for 1 hour, tonight or the whole trip) | App functionality | Only while a trip is on and sharing is on; latest position only, rounded to about 11 m; deleted when sharing stops, the trip ends or you leave it. Background location: see `docs/PLAY_BACKGROUND_LOCATION.md` |
| Location → Approximate location | No | | | | The trip's destination is typed or picked, not read from the device |
| Personal info → Name | Yes | No | Required | App functionality, account management | Shown to the people on your trips |
| Personal info → Email address | Yes | No | Required for email sign-in (not for guests) | Account management | |
| Personal info → Phone number | Yes | No | Only with phone sign-in, or a number you invite | Account management, app functionality | |
| Financial info → Purchase history | Yes | No | Optional | App functionality | Tripley Pro status, through Google Play and RevenueCat |
| Financial info → Other financial info | Yes | No | Optional | App functionality | Bills, balances, and the payment handles you choose to add (UPI ID, IBAN…). No card or bank logins |
| Photos and videos → Photos | Yes | No | Optional | App functionality | Receipts, trip photos, covers, feedback screenshots: only what you pick |
| Files and docs | Yes | No | Optional | App functionality | Booking confirmations you upload, and PDFs attached to booking emails you forward (once forwarding is switched on) |
| Messages → Other in-app messages | Yes | No | Optional | App functionality | Posts and comments in a trip, seen by its members |
| App activity → Other user-generated content | Yes | No | Optional | App functionality | Plans, polls, ideas, packing lists, scrapbook, travel passport, feedback |
| App activity → App interactions | No | | | | Change when opt-in analytics is switched on (below) |
| App info and performance → Crash logs, Diagnostics | No | | | | Change when crash reports are switched on (below) |
| Device or other IDs | Yes | No | Required for notifications | App functionality | The push notification token |
| Contacts | No | | | | Only the one number you pick is used; the address book isn't uploaded |
| Messages → Emails | No until forwarding is on, then Yes | No | Optional | App functionality | Only booking emails you forward to your private address for a trip; read by our own AI, not kept (the booking and its PDF are). Change this row on the day `EXPO_PUBLIC_INBOUND_ADDRESS` is set |
| Web browsing, Audio, Health, Calendar, Messages (SMS) | No | | | | |

## When crash reports and analytics are switched on

Crash reports (Sentry) and opt-in usage analytics (PostHog) are built in and off until their keys are set (README, "Crash reports and usage analytics"). The Privacy Policy adds them by itself in a build that has them on; on the day each is switched on, update this form:

- **Crash logs and diagnostics (Sentry):** Collected yes, shared no (Sentry is a service provider), required, purpose "Analytics" and "App functionality". Locations, emails and trip content are removed before sending.
- **App interactions (PostHog):** Collected yes, shared no, **optional** (asked on first launch, can be switched off in settings), purpose "Analytics". Screen and feature names only: never locations, bills or trip content.

## Account deletion page

Play asks for a public page that names the app, says how to ask for deletion and what is deleted or kept. That's `/account-deletion` (`src/app/account-deletion.tsx`, text `ACCOUNT_DELETION` in `src/lib/legal.ts`): open it signed out to check.
