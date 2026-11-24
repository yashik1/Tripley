/**
 * "Add to calendar" links: the web server answers /cal/<token>.ics with the
 * person's trips (scripts/serve-web.cjs, calendar_feed() in the database).
 * Calendar apps subscribe to it and refresh it every few hours.
 */
import { config } from '@/config';

/** https link to the calendar file (all your trips, or one). */
export function calendarUrl(token: string, tripId?: string | null, domain: string = config.appDomain): string {
  return `https://${domain}/cal/${token}.ics${tripId ? `?trip=${tripId}` : ''}`;
}

/** webcal: makes Apple Calendar and Outlook subscribe instead of importing once. */
export function webcalUrl(httpsUrl: string): string {
  return httpsUrl.replace(/^https?:\/\//, 'webcal://');
}

/** Google Calendar's "add by URL" page for a subscription. */
export function googleCalendarUrl(httpsUrl: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl(httpsUrl))}`;
}
