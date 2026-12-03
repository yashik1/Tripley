/**
 * The plan as a timeline for the day: which stops are done, which is on now,
 * which is next (and how soon), and the free time between stops. Times are
 * the trip's local times ("HH:MM:SS"), so "now" is read in the trip's time
 * zone when it has one.
 */
import type { ItineraryItem } from './types';

export type StopState = 'done' | 'now' | 'next';
export type TimelineEntry = {
  state: StopState | null;
  /** For the next stop: minutes until it starts. */
  startsIn: number | null;
  /** Free time since the stop before it ended, when that's an hour or more. */
  freeBefore: number | null;
};

/** A stop with a start time but no end is taken to last this long. */
export const ASSUMED_MINUTES = 60;
/** Gaps shorter than this aren't worth pointing out. */
export const FREE_MINUTES = 60;

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Today's date and the minute of the day in a time zone (the device's when there's none, or it's unknown). */
export function localNow(timeZone: string | null | undefined, now: number): { day: string; minutes: number } {
  const date = new Date(now);
  if (timeZone) {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
          .formatToParts(date)
          .map((p) => [p.type, p.value]),
      );
      return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
    } catch {
      // An unknown zone: fall through to the device's clock.
    }
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return { day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, minutes: date.getHours() * 60 + date.getMinutes() };
}

/** One day's stops, in plan order: id -> where it stands. */
export function dayTimeline(
  items: Pick<ItineraryItem, 'id' | 'day' | 'starts_at' | 'ends_at'>[],
  day: string,
  now: { day: string; minutes: number },
): Map<string, TimelineEntry> {
  const out = new Map<string, TimelineEntry>();
  const span = (i: Pick<ItineraryItem, 'starts_at' | 'ends_at'>) => {
    const start = toMinutes(i.starts_at!);
    let end = i.ends_at ? toMinutes(i.ends_at) : start + ASSUMED_MINUTES;
    if (end <= start) end = i.ends_at ? 24 * 60 : start + ASSUMED_MINUTES; // runs past midnight
    return { start, end };
  };
  const isToday = day === now.day;
  const upcoming = isToday
    ? items.filter((i) => i.starts_at && span(i).start > now.minutes).sort((a, b) => span(a).start - span(b).start)[0]
    : undefined;

  items.forEach((item, n) => {
    let state: StopState | null = null;
    let startsIn: number | null = null;
    let freeBefore: number | null = null;
    if (item.starts_at) {
      const { start, end } = span(item);
      if (isToday) {
        if (end <= now.minutes) state = 'done';
        else if (start <= now.minutes) state = 'now';
        else if (item.id === upcoming?.id) {
          state = 'next';
          startsIn = start - now.minutes;
        }
      }
      // Free time: only between two stops next to each other in the plan, the first with a known end.
      const before = items[n - 1];
      if (before?.starts_at && before.ends_at) {
        const prev = span(before);
        if (start >= prev.start && start - prev.end >= FREE_MINUTES) freeBefore = start - prev.end;
      }
    }
    out.set(item.id, { state, startsIn, freeBefore });
  });
  return out;
}

/** 45 -> "45 min", 120 -> "2 h", 150 -> "2 h 30 min". */
export function formatMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
