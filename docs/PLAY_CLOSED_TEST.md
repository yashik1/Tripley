# Google Play closed test: step by step

A personal Play developer account created after November 2023 must run a closed test with at least 12 testers for 14 days in a row before it can publish to production. This is the checklist for that first upload.

## Before the first upload (can't be changed later)

1. **Pick the final name and app id.** The Android package (`brand.json` → `androidPackage`, today `app.tripley`) is fixed forever once uploaded. If the app will be renamed, rename first: `node scripts/rename.cjs --name <Name> --domain <domain> --package <com.example.app>` (see README, "Renaming the app").
2. **Expo project:** `npx eas-cli@latest init` links the app to an EAS project (adds `extra.eas.projectId`).

## Build and upload

1. Build the release bundle (AAB) on EAS: `npx eas-cli@latest build --platform android --profile production`. The `production` profile builds an app bundle and counts the version code up by itself.
2. In Play Console: create the app (name, default language English, app, free).
3. The first upload has to be by hand: Test and release → Testing → Closed testing → Create track (or use "Alpha") → Create release → upload the `.aab` from the EAS build page. Google then manages the app signing key.
4. Later uploads can go straight from EAS: `npx eas-cli@latest submit --platform android --profile production` sends the latest build to the closed-testing track ("alpha") as a draft. It needs a Google service account key (Play Console → Users and permissions), stored as an EAS secret file. Never commit it.

## App content (Policy → App content)

- **Privacy policy:** `https://<your domain>/privacy`
- **App access:** give a demo account (email and password) with a trip already set up.
- **Ads:** No ads.
- **Content rating:** fill in the questionnaire (user-generated content and location sharing between users: yes).
- **Target audience:** 18 and over (the Terms say so).
- **Data safety:** `docs/PLAY_DATA_SAFETY.md`.
- **Location permissions:** the background-location declaration and demo video: `docs/PLAY_BACKGROUND_LOCATION.md`.
- **Account deletion:** `https://<your domain>/account-deletion`.

## Testers

1. Testing → Closed testing → Testers: make an email list with the 12+ testers' Google accounts (more is safer: someone always drops out).
2. Send them the opt-in link. Each must accept it and install from Play, and keep the app for the whole 14 days.
3. App links: once Google has the app signing key, copy its SHA-256 fingerprint (Test and release → App integrity → App signing) into `ANDROID_CERT_SHA256` on the Railway `web` service, so invite links open the app.

## After 14 days

Play Console → Dashboard → "Apply for production". Google asks how the test went (what testers said and what changed): the feedback in the admin page (`/admin`) is the record of that.
