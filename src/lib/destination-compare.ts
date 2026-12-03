/**
 * Comparing destinations in a "Where to?" poll (a ranked poll of places):
 * the group's order of preference, side by side with what people on the
 * trip estimate each place costs per person, how long getting there takes,
 * and how that fits the budget. Estimates are the group's own guesses, never
 * prices: each one says who made it and when. Pure:
 * tests/unit/destination-compare.test.ts.
 */
import { guideTitle, articleUrl } from './guide';
import { pollResults } from './group-decisions';
import type { Poll } from './types';

export type DestinationEstimate = {
  option_id: string;
  user_id: string;
  currency: string;
  travel_minor: number | null;
  night_minor: number | null;
  day_minor: number | null;
  travel_hours: number | null;
  note: string | null;
  updated_at: string;
};

export type ComparedPlace = {
  id: string;
  label: string;
  lat: number | null;
  lng: number | null;
  /** Borda points, how many put it first, your place for it, and whether it leads. */
  points: number;
  firsts: number;
  myRank: number | null;
  leading: boolean;
  /** The middle of the group's estimates for each part (per person), and how many gave one. */
  travel: number | null;
  night: number | null;
  day: number | null;
  hours: number | null;
  estimates: number;
  /** Who estimated, newest first, with their note. */
  by: { userId: string; name: string; updatedAt: string; note: string | null }[];
  /**
   * Per person for the whole trip: getting there + nights × a night + days ×
   * a day, from the parts someone estimated. `missing` lists the parts nobody
   * has, so the total isn't mistaken for complete.
   */
  perPerson: number | null;
  missing: ('travel' | 'night' | 'day')[];
  /** Against the budget per person (budget ÷ people): positive is to spare, negative over. */
  vsBudget: number | null;
  guideUrl: string | null;
};

export type DestinationComparison = {
  places: ComparedPlace[];
  /** How the winner is worked out, in words. */
  rule: string;
  /** The trip length the totals are for, and whether it's a guess (no dates or length set). */
  days: number;
  nights: number;
  lengthAssumed: boolean;
  budgetEach: number | null;
  voted: number;
  waiting: number;
  /** One line on where the group stands. */
  headline: string;
  /** strong: every voter has the leader in their top 2; leaning: it leads; tied; none: no votes. */
  consensus: 'strong' | 'leaning' | 'tied' | 'none';
};

/** Assumed when the trip has neither dates nor a length yet. */
export const ASSUMED_DAYS = 4;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function tripDays(trip: { starts_on: string | null; ends_on: string | null; date_length?: number | null }): number | null {
  if (trip.starts_on && trip.ends_on && trip.ends_on >= trip.starts_on) {
    return Math.round((Date.parse(`${trip.ends_on}T12:00:00Z`) - Date.parse(`${trip.starts_on}T12:00:00Z`)) / 86_400_000) + 1;
  }
  return trip.date_length && trip.date_length > 0 ? trip.date_length : null;
}

export function compareDestinations(x: {
  poll: Poll;
  estimates: DestinationEstimate[];
  trip: { base_currency: string; budget_minor?: number | null; starts_on: string | null; ends_on: string | null; date_length?: number | null };
  members: number;
  me: string;
  nameOf: (id: string) => string;
  now?: number;
}): DestinationComparison {
  const results = pollResults({ ...x.poll, ranked: true }, x.me, x.now);
  const known = tripDays(x.trip);
  const days = known ?? ASSUMED_DAYS;
  const nights = Math.max(1, days - 1);
  const people = Math.max(1, x.members);
  const budget = x.trip.budget_minor != null && Number(x.trip.budget_minor) > 0 ? Number(x.trip.budget_minor) : null;
  const budgetEach = budget === null ? null : Math.round(budget / people);

  const places: ComparedPlace[] = results.options.map((o) => {
    const option = x.poll.poll_options.find((p) => p.id === o.id);
    // Only estimates in the trip's currency can be compared (it can't change once there are bills).
    const mine = x.estimates.filter((e) => e.option_id === o.id && e.currency === x.trip.base_currency);
    const part = (k: 'travel_minor' | 'night_minor' | 'day_minor') => median(mine.map((e) => e[k]).filter((v): v is number => v != null).map(Number));
    const travel = part('travel_minor');
    const night = part('night_minor');
    const day = part('day_minor');
    const hoursList = mine.map((e) => e.travel_hours).filter((v): v is number => v != null).map(Number);
    const hours = hoursList.length ? Math.round(median(hoursList.map((h) => h * 10))!) / 10 : null;
    const missing = (['travel', 'night', 'day'] as const).filter((k) => ({ travel, night, day })[k] === null);
    const perPerson = missing.length === 3 ? null : (travel ?? 0) + nights * (night ?? 0) + days * (day ?? 0);
    const title = guideTitle(o.label);
    return {
      id: o.id,
      label: o.label,
      lat: option?.lat ?? null,
      lng: option?.lng ?? null,
      points: o.points ?? 0,
      firsts: o.count,
      myRank: o.myRank ?? null,
      leading: o.leading,
      travel,
      night,
      day,
      hours,
      estimates: mine.length,
      by: [...mine]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((e) => ({ userId: e.user_id, name: x.nameOf(e.user_id), updatedAt: e.updated_at, note: e.note })),
      perPerson,
      missing: [...missing],
      vsBudget: budgetEach !== null && perPerson !== null ? budgetEach - perPerson : null,
      guideUrl: title ? articleUrl(title) : null,
    };
  });

  const n = places.length;
  const byFirsts = x.poll.count_rule === 'firsts';
  const scoring = `With ${n} places, a first choice scores ${n} points, a second ${n - 1}, and so on`;
  const rule = byFirsts
    ? `Most first choices: everyone puts the places in order, and the place most people put first wins. A tie goes to the one with more points (${scoring.charAt(0).toLowerCase()}${scoring.slice(1)}). Everyone’s vote counts the same.`
    : `Points for every place: everyone puts the places in order. ${scoring}; the most points wins. Everyone’s vote counts the same.`;
  const voted = results.total;
  const leaders = places.filter((p) => p.leading);
  let headline: string;
  let consensus: DestinationComparison['consensus'];
  if (voted === 0) {
    headline = 'No votes yet';
    consensus = 'none';
  } else if (leaders.length > 1) {
    headline = byFirsts
      ? `Tied: ${leaders.map((p) => p.label).join(' and ')}, ${leaders[0].firsts} first ${leaders[0].firsts === 1 ? 'choice' : 'choices'} and ${leaders[0].points} points each`
      : `Tied: ${leaders.map((p) => p.label).join(' and ')}, ${leaders[0].points} points each`;
    consensus = 'tied';
  } else {
    const lead = leaders[0];
    // Everyone who voted has the leader first or second.
    const ranks = new Map<string, { option_id: string; rank: number }[]>();
    for (const v of x.poll.poll_votes) ranks.set(v.user_id, [...(ranks.get(v.user_id) ?? []), { option_id: v.option_id, rank: v.rank ?? 99 }]);
    const topTwo = [...ranks.values()].every((list) => [...list].sort((a, b) => a.rank - b.rank).slice(0, 2).some((v) => v.option_id === lead.id));
    consensus = topTwo ? 'strong' : 'leaning';
    const score = byFirsts
      ? `${lead.firsts} first ${lead.firsts === 1 ? 'choice' : 'choices'} of ${voted} (${lead.points} points)`
      : `${lead.points} points (first choice for ${lead.firsts} of ${voted})`;
    headline = `${lead.label} leads with ${score}${topTwo ? ', and it’s in everyone’s top 2' : ''}`;
  }

  return { places, rule, days, nights, lengthAssumed: known === null, budgetEach, voted, waiting: Math.max(0, x.members - voted), headline, consensus };
}
