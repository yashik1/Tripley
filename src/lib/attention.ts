/**
 * "Needs you": the things on a trip waiting for this person, worked out from
 * data the trip screen already has (no extra requests). Each kind shows at
 * most once, with a count when there are several, and opens the screen where
 * it's done. Urgent ones (a deadline in the next two days, a payment someone
 * is waiting on) come first.
 *
 * Also the trip overview's layout for each phase (planning, upcoming, on
 * now, completed): which quick actions it offers and which parts come first.
 */
import { formatMoney } from './currency';
import { formatDate } from './format';
import { pollIsOpen } from './group-decisions';
import type { TripStatusKind } from './trip-status';
import type { Availability, Booking, ItineraryItem, ItineraryRsvp, Poll, Settlement, TripTask } from './types';

export type AttentionKind =
  | 'confirm_payment'
  | 'payment_disputed'
  | 'cancel_by'
  | 'vote'
  | 'rsvp'
  | 'dates'
  | 'review_booking'
  | 'my_tasks'
  | 'pick_bed'
  | 'settle_up';

export type AttentionItem = {
  kind: AttentionKind;
  title: string;
  detail: string | null;
  /** The screen where it's done (an expo-router path). */
  href: string;
  urgent: boolean;
};

export type AttentionInput = {
  tripId: string;
  me: string;
  /** YYYY-MM-DD, the device's day (as everywhere else in the app). */
  today: string;
  now: number;
  phase: TripStatusKind;
  /** The trip isn't over or archived, so things can still be changed. */
  active: boolean;
  trip: { date_window_start: string | null; starts_on: string | null; base_currency: string };
  polls: Pick<Poll, 'id' | 'question' | 'closed_at' | 'closes_at' | 'poll_votes'>[];
  items: Pick<ItineraryItem, 'id' | 'day' | 'title' | 'created_by'>[];
  rsvps: ItineraryRsvp[];
  availability: Pick<Availability, 'user_id'>[];
  bookings: Pick<Booking, 'id' | 'title' | 'needs_review' | 'created_by' | 'cancel_by' | 'traveller_ids'>[];
  settlements: Pick<Settlement, 'id' | 'from_user' | 'to_user' | 'status' | 'amount_base_minor' | 'responded_at'>[];
  tasks: Pick<TripTask, 'kind' | 'assignee_id' | 'done' | 'title'>[];
  /** The trip has rooms and you haven't picked a bed. */
  bedMissing: boolean;
  /** Your balance on the trip in its currency's minor units: negative means you owe. */
  myNetMinor: number;
  nameOf: (userId: string) => string;
};

const DAY = 86_400_000;
/** How far ahead unanswered plans count ("are you in?"). */
export const RSVP_DAYS_AHEAD = 14;
/** A payment marked "not received" shows for this long. */
export const DISPUTE_DAYS = 7;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const daysFrom = (today: string, day: string) => Math.round(dayNumber(day) - dayNumber(today));
const whenDay = (today: string, day: string) => {
  const n = daysFrom(today, day);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : formatDate(day);
};

/** The order kinds show in when neither (or both) is urgent. */
const ORDER: AttentionKind[] = ['confirm_payment', 'payment_disputed', 'cancel_by', 'vote', 'rsvp', 'dates', 'review_booking', 'my_tasks', 'pick_bed', 'settle_up'];

export function attentionItems(x: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  const base = x.trip.base_currency;
  const trip = `/trip/${x.tripId}`;

  // Someone says they paid you: confirm it (they're waiting on you).
  const toConfirm = x.settlements.filter((s) => s.to_user === x.me && s.status === 'paid');
  if (toConfirm.length) {
    const one = toConfirm[0];
    out.push({
      kind: 'confirm_payment',
      title: toConfirm.length === 1 ? `Did ${x.nameOf(one.from_user)} pay you ${formatMoney(one.amount_base_minor, base)}?` : `${toConfirm.length} payments to confirm`,
      detail: 'Confirm it, or say it hasn’t arrived',
      href: `${trip}/balances`,
      urgent: true,
    });
  }

  // A payment you sent was marked "not received" (recently).
  const disputed = x.settlements.filter(
    (s) => s.from_user === x.me && s.status === 'disputed' && s.responded_at && x.now - Date.parse(s.responded_at) < DISPUTE_DAYS * DAY,
  );
  if (disputed.length) {
    const one = disputed[0];
    out.push({
      kind: 'payment_disputed',
      title:
        disputed.length === 1
          ? `${x.nameOf(one.to_user)} hasn’t received your ${formatMoney(one.amount_base_minor, base)}`
          : `${disputed.length} payments marked not received`,
      detail: 'Check how you sent it, then pay again or talk it through',
      href: `${trip}/balances`,
      urgent: false,
    });
  }

  // Free cancellation ending in the next 3 days, on a booking that's yours or that you're on.
  const cancelSoon = x.bookings
    .filter((b) => b.cancel_by && (b.created_by === x.me || b.traveller_ids.includes(x.me)))
    .filter((b) => {
      const n = daysFrom(x.today, b.cancel_by!);
      return n >= 0 && n <= 3;
    })
    .sort((a, b) => a.cancel_by!.localeCompare(b.cancel_by!));
  if (cancelSoon.length && x.active) {
    const one = cancelSoon[0];
    out.push({
      kind: 'cancel_by',
      title: `Free cancellation ends ${whenDay(x.today, one.cancel_by!)}: ${one.title}`,
      detail: cancelSoon.length > 1 ? `and ${cancelSoon.length - 1} more ${plural(cancelSoon.length - 1, 'booking', 'bookings')}` : 'Keep it, or cancel before then',
      href: `${trip}/bookings`,
      urgent: daysFrom(x.today, one.cancel_by!) <= 1,
    });
  }

  // Open polls you haven't voted in.
  const unvoted = x.polls.filter((p) => pollIsOpen(p, x.now) && !p.poll_votes.some((v) => v.user_id === x.me));
  if (unvoted.length) {
    const closing = unvoted
      .filter((p) => p.closes_at)
      .sort((a, b) => Date.parse(a.closes_at!) - Date.parse(b.closes_at!));
    const soon = closing.find((p) => Date.parse(p.closes_at!) - x.now < 2 * DAY);
    const one = soon ?? unvoted[0];
    out.push({
      kind: 'vote',
      title: unvoted.length === 1 ? `Vote: ${one.question}` : `${unvoted.length} polls waiting for your vote`,
      detail: soon ? `“${soon.question}” closes soon` : null,
      href: unvoted.length === 1 ? `${trip}/poll/${one.id}` : `${trip}/polls`,
      urgent: !!soon,
    });
  }

  // Plans in the next two weeks you haven't answered (not your own: you're going).
  if (x.active) {
    const answered = new Set(x.rsvps.filter((r) => r.user_id === x.me).map((r) => r.item_id));
    const open = x.items
      .filter((i) => i.created_by !== x.me && !answered.has(i.id))
      .filter((i) => {
        const n = daysFrom(x.today, i.day);
        return n >= 0 && n < RSVP_DAYS_AHEAD;
      })
      .sort((a, b) => a.day.localeCompare(b.day));
    if (open.length) {
      const one = open[0];
      out.push({
        kind: 'rsvp',
        title: open.length === 1 ? `Are you in? ${one.title}` : `${open.length} plans need your answer`,
        detail: open.length === 1 ? `${whenDay(x.today, one.day)[0].toUpperCase()}${whenDay(x.today, one.day).slice(1)}` : `First: ${one.title}, ${whenDay(x.today, one.day)}`,
        href: open.length === 1 ? `${trip}/plan/${one.id}` : `${trip}/plan`,
        urgent: daysFrom(x.today, one.day) <= 1,
      });
    }
  }

  // The group is picking dates and you haven't said when you can go.
  if (x.active && x.trip.date_window_start && !x.trip.starts_on && !x.availability.some((a) => a.user_id === x.me)) {
    out.push({ kind: 'dates', title: 'When can you go? Tick your days', detail: 'The group is picking dates', href: `${trip}/dates`, urgent: false });
  }

  // Bookings read from your emails, waiting for you to check them.
  const review = x.bookings.filter((b) => b.needs_review && b.created_by === x.me);
  if (review.length) {
    out.push({
      kind: 'review_booking',
      title: review.length === 1 ? `Check the booking from your email: ${review[0].title}` : `${review.length} bookings from your email to check`,
      detail: 'Only you can see them until you do',
      href: `${trip}/bookings`,
      urgent: false,
    });
  }

  // Group tasks given to you.
  const mine = x.tasks.filter((t) => t.kind === 'group' && t.assignee_id === x.me && !t.done);
  if (mine.length && x.phase !== 'completed') {
    out.push({
      kind: 'my_tasks',
      title: mine.length === 1 ? `To do: ${mine[0].title}` : `${mine.length} group tasks for you`,
      detail: null,
      href: `${trip}/prepare`,
      urgent: false,
    });
  }

  if (x.bedMissing && x.active && x.phase !== 'completed') {
    out.push({ kind: 'pick_bed', title: 'Pick your bed', detail: 'Rooms are set up for the stay', href: `${trip}/stays`, urgent: false });
  }

  // After the trip: you still owe money.
  if (x.phase === 'completed' && x.myNetMinor < 0) {
    out.push({ kind: 'settle_up', title: `Settle up: you owe ${formatMoney(-x.myNetMinor, base)}`, detail: null, href: `${trip}/balances`, urgent: false });
  }

  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

export type QuickActionKey = 'plan' | 'bill' | 'pin' | 'invite' | 'dates' | 'prepare' | 'post' | 'whos_where' | 'safety' | 'settle' | 'memories' | 'share';
export type OverviewSection = 'next' | 'memories' | 'prepare' | 'safety' | 'share' | 'progress';

/**
 * What the overview offers in each phase. Before the trip: planning; on the
 * trip: today's plan, bills, photos and each other; after: settling up and
 * memories. A trip that's over has no actions that change it, except money.
 */
export function overviewLayout(phase: TripStatusKind, opts: { active: boolean; pickingDates: boolean }): { actions: QuickActionKey[]; sections: OverviewSection[] } {
  if (phase === 'completed') {
    return { actions: ['settle', 'memories', 'share', 'bill'], sections: ['memories', 'share', 'next'] };
  }
  if (!opts.active) return { actions: [], sections: ['next', 'share'] };
  if (phase === 'ongoing') {
    return { actions: ['bill', 'post', 'whos_where', 'safety'], sections: ['next', 'memories', 'safety', 'prepare', 'share'] };
  }
  if (phase === 'upcoming') {
    return { actions: ['plan', 'prepare', 'bill', 'invite'], sections: ['next', 'prepare', 'progress', 'safety', 'share'] };
  }
  return {
    actions: opts.pickingDates ? ['dates', 'plan', 'invite', 'pin'] : ['plan', 'invite', 'pin', 'bill'],
    sections: ['progress', 'next', 'prepare', 'safety', 'share'],
  };
}
