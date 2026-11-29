/**
 * Features that are built but switched off per build. Each is off unless its
 * EXPO_PUBLIC_* variable is "on" when the app is built.
 *
 * Flight status (archived, 29 November 2026): the code is kept but not in
 * production. To bring it back: add 'flight-status' to the router's list in
 * supabase/functions/main/index.ts, set FLIGHT_STATUS_API_KEY (an API.Market
 * key for AeroDataBox) on the functions service, and build the app with
 * EXPO_PUBLIC_FLIGHT_STATUS=on.
 */
export const FLIGHT_STATUS_ON = process.env.EXPO_PUBLIC_FLIGHT_STATUS === 'on';
