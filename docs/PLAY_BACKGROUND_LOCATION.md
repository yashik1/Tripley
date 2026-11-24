# Google Play: background location declaration

The Android app asks for "Allow all the time" location so the trip map keeps
showing you to your friends while Tripley is closed. Google Play reviews this
separately: submit the declaration below with the first build you upload to a
testing track (Play Console → App content → Sensitive permissions → Location
permissions).

## In-app prominent disclosure (already in the app)
Shown after "while using the app" is allowed and right before Android's
"Allow all the time" prompt (`src/location/disclosure.ts`). The person taps
**Continue** or **Cancel**; Cancel keeps sharing to while the app is open.

> **Share your location while Tripley is closed?**
> Tripley collects your location to show it to the friends on your trips and
> to tell them when you arrive at a saved place, even when the app is closed or
> not in use. Only people on your trips see it, and only while you share it.
> You can pause or stop sharing anytime from the trip map. On the next screen,
> choose "Allow all the time".

## Declaration form answers
- **Feature that needs it:** live trip map. Members of a trip see each other's
  latest position, and get an arrival alert when someone reaches a saved place
  (the hotel, a meeting point), while the phone is in a pocket.
- **Why background, not just while open:** travellers check the map when they
  need it (lost in a crowd, waiting at a meeting point); the friend they're
  looking for usually has the app closed.
- **Who sees it:** only the people on that trip. Only the latest position is
  kept (no history); it's deleted when the trip ends or the person leaves.
- **Control:** sharing is per trip and off until the person turns it on from
  the trip map, for 1 hour, until tonight or the whole trip; it stops by itself
  at that time (a server job also switches it off and tells them). It can be
  stopped from the map, and an ongoing notification shows while it runs.
  Positions are stored rounded to about 11 m.

## Demo video script (30–60 seconds, screen recording on an Android phone)
Upload it unlisted to YouTube and paste the link in the declaration.
1. Open Tripley, open a trip ("Lisbon weekend"), tap **Map**.
2. Tap **Whole trip** under "Your location is off". Show Android's "While using the app" prompt; allow.
3. Show Tripley's disclosure ("Share your location while Tripley is closed?");
   tap **Continue**.
4. Show Android's location settings screen; choose **Allow all the time**.
5. Back in Tripley: your dot on the map, and the ongoing notification
   "Sharing location with Lisbon weekend".
6. Close the app. On a second phone (a friend on the same trip), show your dot
   still updating on their map.
7. Back on the first phone: open the map and tap **Stop sharing** to show it stops.
