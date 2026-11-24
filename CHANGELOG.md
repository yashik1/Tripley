# Changelog

What changed, newest first. Details are in each commit; the plan is in `IMPLEMENTATION_PLAN.md` and the current state in `AUDIT_REPORT.md`.

## 24 November 2026: the implementation brief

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
