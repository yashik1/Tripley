/**
 * Forwarding booking emails: each person has a private address per trip, the
 * inbound address with "+<token>" (abc123+<token>@inbound.postmarkapp.com).
 * Pure, so it can be unit tested.
 */

/**
 * A token: 26 lowercase base32 characters (128 random bits), or 24 hex for
 * addresses made before December 2026. Both keep Postmark's own address
 * (32 characters before the @) within email's 64.
 */
const TOKEN = /^(?:[a-z2-7]{26}|[0-9a-f]{24})$/;

/** Your address for a trip, or null when forwarding isn't set up (no inbound address). */
export function inboxAddress(base: string, token: string): string | null {
  const m = /^([^@\s+]+)@([^@\s]+\.[^@\s]+)$/.exec(base.trim());
  if (!m || !TOKEN.test(token)) return null;
  return `${m[1]}+${token}@${m[2]}`;
}

/** Whether forwarding is set up on this build. */
export function inboxConfigured(base: string): boolean {
  return /^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(base.trim());
}
