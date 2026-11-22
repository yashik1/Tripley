/**
 * MET Norway asks apps to name themselves and a way to reach them in the
 * User-Agent (their terms of service); the phone app can set it.
 */
export function weatherHeaders(): Record<string, string> {
  return { 'User-Agent': `Tripley/1.0 (https://${process.env.EXPO_PUBLIC_APP_DOMAIN || 'tripley.app'})` };
}
