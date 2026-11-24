/**
 * Forwarding booking emails: each person has a private address per trip, the
 * inbound address with "+<token>" (abc123+<token>@inbound.postmarkapp.com).
 * Pure, so it can be unit tested.
 */

/** Your address for a trip, or null when forwarding isn't set up (no inbound address). */
export function inboxAddress(base: string, token: string): string | null {
  const m = /^([^@\s+]+)@([^@\s]+\.[^@\s]+)$/.exec(base.trim());
  if (!m || !/^[0-9a-f]{24}$/.test(token)) return null;
  return `${m[1]}+${token}@${m[2]}`;
}

/** Whether forwarding is set up on this build. */
export function inboxConfigured(base: string): boolean {
  return /^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(base.trim());
}
