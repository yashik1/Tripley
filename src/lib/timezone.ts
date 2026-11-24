/**
 * A trip's time zone, so reminders arrive at the right local time: from the
 * destination's map point (an offline lookup, no network), else this device's.
 */
import tzlookup from '@photostructure/tz-lookup';

/** This device's time zone ("Europe/Lisbon"), or null if the system doesn't say. */
export function deviceTimeZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz !== 'Etc/Unknown' ? tz : null;
  } catch {
    return null;
  }
}

/** The time zone at a map point, or null for an invalid point. */
export function timeZoneAt(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  try {
    return tzlookup(lat, lng);
  } catch {
    return null;
  }
}

/** The best guess for a trip: where it's going, else where the organizer is. */
export function guessTripTimeZone(trip: { destination_lat?: number | null; destination_lng?: number | null }): string | null {
  return timeZoneAt(trip.destination_lat, trip.destination_lng) ?? deviceTimeZone();
}

/** "Europe/Lisbon (14:05 now)", for settings. */
export function timeZoneLabel(tz: string, now = new Date()): string {
  try {
    const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(now);
    return `${tz.replace(/_/g, ' ')} (${time} there now)`;
  } catch {
    return tz.replace(/_/g, ' ');
  }
}
