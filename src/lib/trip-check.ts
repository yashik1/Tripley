/**
 * A trip check worked out on the device, without AI, from what the app has
 * already loaded: what's still open for the trip. "Ask about this trip" shows
 * it first, and it's all that screen shows when the AI is off or out of reach.
 *
 * Only what the person can see counts: a friend's private booking isn't
 * known here, so the nights check says "that you can see".
 */
import { findConflicts } from './itinerary';
import type { Booking, ItineraryItem } from './types';

export type TripCheckItem = {
  key: 'dates' | 'destination' | 'empty_days' | 'nights' | 'clashes' | 'budget';
  title: string;
  detail: string;
  /** The screen where it's sorted out. */
  to: 'dates' | 'polls' | 'plan' | 'bookings' | 'bills';
};

export type TripCheck = { phase: 'undated' | 'before' | 'during' | 'after'; items: TripCheckItem[] };

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
}
/** "Fri 12, Sat 13 and 2 more". */
function listOf(labels: string[], max = 3): string {
  if (labels.length <= max) return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}` : (labels[0] ?? '');
  return `${labels.slice(0, max).join(', ')} and ${labels.length - max} more`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function tripCheck(x: {
  trip: { starts_on: string | null; ends_on: string | null; destination: string | null };
  today: string;
  items: Pick<ItineraryItem, 'id' | 'day' | 'title' | 'starts_at' | 'ends_at'>[];
  bookings: Pick<Booking, 'kind' | 'start_day' | 'end_day' | 'needs_review'>[];
  /** The group's budget (minor units) or null, what the bills add up to, and how far over the pace of the trip leads (from budget insights). */
  money: { budget: number | null; spent: number; paceOver: number | null };
  formatMoney: (minor: number) => string;
  dayLabel: (day: string) => string;
}): TripCheck {
  const { trip, today } = x;
  const items: TripCheckItem[] = [];
  if (!trip.destination?.trim()) {
    items.push({ key: 'destination', title: 'No destination yet', detail: 'Start a “Where to?” poll to compare places and decide together.', to: 'polls' });
  }
  const dated = !!trip.starts_on && !!trip.ends_on && trip.starts_on <= trip.ends_on;
  if (!dated) {
    items.push({ key: 'dates', title: 'No dates yet', detail: 'Pick dates so the group can plan each day and book places to stay.', to: 'dates' });
    return { phase: 'undated', items };
  }
  if (today > trip.ends_on!) return { phase: 'after', items: [] };
  const phase = today < trip.starts_on! ? 'before' : 'during';
  const from = today > trip.starts_on! ? today : trip.starts_on!;

  // Days to come with nothing in the plan.
  const planned = new Set(x.items.map((i) => i.day));
  const empty = daysBetween(from, trip.ends_on!).filter((d) => !planned.has(d));
  if (empty.length) {
    items.push({ key: 'empty_days', title: `${plural(empty.length, 'day')} with nothing planned`, detail: listOf(empty.map(x.dayLabel)), to: 'plan' });
  }

  // Nights to come without a place to stay: a stay covers its first night up to the night before it ends.
  const stays = x.bookings.filter((b) => b.kind === 'stay' && !b.needs_review && b.start_day);
  const covered = (night: string) => stays.some((b) => b.start_day! <= night && night < (b.end_day && b.end_day > b.start_day! ? b.end_day : addDays(b.start_day!, 1)));
  const nights = trip.ends_on! > from ? daysBetween(from, addDays(trip.ends_on!, -1)).filter((n) => !covered(n)) : [];
  if (nights.length) {
    items.push({
      key: 'nights',
      title: `${plural(nights.length, 'night')} without a place to stay`,
      detail: `${listOf(nights.map(x.dayLabel))}: no stay booked that you can see.`,
      to: 'bookings',
    });
  }

  // Stops to come whose times overlap.
  const upcoming = x.items.filter((i) => i.day >= today);
  const clashes = findConflicts(upcoming);
  if (clashes.size) {
    const first = upcoming.filter((i) => clashes.has(i.id)).sort((a, b) => a.day.localeCompare(b.day) || (a.starts_at ?? '').localeCompare(b.starts_at ?? ''))[0];
    items.push({
      key: 'clashes',
      title: `${plural(clashes.size, 'stop')} overlap`,
      detail: `${x.dayLabel(first.day)}: ${first.title} and ${clashes.get(first.id)![0]}${clashes.size > 2 ? ', and more' : ''}`,
      to: 'plan',
    });
  }

  // Money: the budget used up, or the pace of the trip so far leading over it.
  const { budget, spent, paceOver } = x.money;
  if (budget !== null && budget > 0 && spent >= budget) {
    items.push({ key: 'budget', title: 'The budget is used up', detail: `${x.formatMoney(spent)} spent of ${x.formatMoney(budget)}.`, to: 'bills' });
  } else if (paceOver !== null && paceOver > 0) {
    items.push({ key: 'budget', title: 'Heading over the budget', detail: `At the pace so far, about ${x.formatMoney(paceOver)} over.`, to: 'bills' });
  }
  return { phase, items };
}
