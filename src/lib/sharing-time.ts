/**
 * How long to share your location: for an hour, until tonight, or for the
 * whole trip. Times are the device's own (it's where you are). Pure, so it
 * can be unit tested.
 */

export type ShareChoice = '1h' | 'tonight' | 'trip';

export const SHARE_CHOICES: { value: ShareChoice; label: string }[] = [
  { value: '1h', label: 'For 1 hour' },
  { value: 'tonight', label: 'Until tonight' },
  { value: 'trip', label: 'Whole trip' },
];

/** When sharing should stop (ISO), or null for the whole trip. Never less than 30 minutes away. */
export function shareUntil(choice: ShareChoice, now: Date = new Date()): string | null {
  if (choice === 'trip') return null;
  if (choice === '1h') return new Date(now.getTime() + 60 * 60_000).toISOString();
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 0, 0);
  return new Date(Math.max(endOfDay.getTime(), now.getTime() + 30 * 60_000)).toISOString();
}

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** "until the trip ends", "until 18:40", "until tomorrow 09:00" (or a date further off). */
export function sharingUntilLabel(until: string | null | undefined, now: Date = new Date()): string {
  if (!until) return 'until the trip ends';
  const end = new Date(until);
  if (Number.isNaN(end.getTime())) return 'until the trip ends';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(end) - day(now)) / 86_400_000);
  if (days <= 0) return `until ${clock(end)}`;
  if (days === 1) return `until tomorrow ${clock(end)}`;
  return `until ${end.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${clock(end)}`;
}

/** Whether a sharing end time has passed. */
export function sharingExpired(until: string | null | undefined, now: number = Date.now()): boolean {
  if (!until) return false;
  const t = Date.parse(until);
  return Number.isFinite(t) && t <= now;
}
