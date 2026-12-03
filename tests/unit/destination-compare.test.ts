/** Comparing destinations in a "Where to?" poll (src/lib/destination-compare.ts). */
import { describe, expect, it } from 'vitest';

import { ASSUMED_DAYS, compareDestinations, median, type DestinationEstimate } from '../../src/lib/destination-compare';
import type { Poll } from '../../src/lib/types';

const names: Record<string, string> = { ana: 'Ana', ben: 'Ben', cleo: 'Cleo', dan: 'Dan' };
const nameOf = (id: string) => names[id] ?? 'Friend';

function poll(votes: [string, string, number][]): Poll {
  return {
    id: 'p1',
    trip_id: 't1',
    created_by: 'ana',
    question: 'Where to in May?',
    allow_change: true,
    multiple: false,
    ranked: true,
    kind: 'destination',
    closes_at: null,
    closed_at: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: null,
    poll_options: [
      { id: 'lis', label: 'Lisbon', position: 0, lat: 38.72, lng: -9.14 },
      { id: 'opo', label: 'Porto, Portugal', position: 1, lat: 41.15, lng: -8.61 },
      { id: 'svq', label: 'Seville', position: 2 },
    ],
    poll_votes: votes.map(([user_id, option_id, rank]) => ({ user_id, option_id, rank })),
  };
}
const est = (user_id: string, option_id: string, travel: number | null, night: number | null, day: number | null, hours: number | null = null, extra: Partial<DestinationEstimate> = {}): DestinationEstimate => ({
  option_id,
  user_id,
  currency: 'EUR',
  travel_minor: travel,
  night_minor: night,
  day_minor: day,
  travel_hours: hours,
  note: null,
  updated_at: '2026-12-02T10:00:00Z',
  ...extra,
});

const TRIP = { base_currency: 'EUR', budget_minor: 200000, starts_on: '2027-05-01', ends_on: '2027-05-04' };
// Porto: Ana 1st, Ben 2nd, Cleo 1st. Lisbon: Ana 2nd, Ben 1st. Seville: Ana 3rd, Cleo 2nd.
const VOTES: [string, string, number][] = [
  ['ana', 'opo', 1], ['ana', 'lis', 2], ['ana', 'svq', 3],
  ['ben', 'lis', 1], ['ben', 'opo', 2],
  ['cleo', 'opo', 1], ['cleo', 'svq', 2],
];
const ESTIMATES = [
  est('ana', 'opo', 10000, 6000, 5000, 2, { note: 'Ryanair from Stansted', updated_at: '2026-12-01T09:00:00Z' }),
  est('ben', 'opo', 14000, null, 4000, 3),
  est('cleo', 'opo', 1, 1, 1, 1, { currency: 'USD' }), // another currency: left out
  est('ben', 'lis', null, 9000, null),
];

describe('comparing destinations', () => {
  const x = compareDestinations({ poll: poll(VOTES), estimates: ESTIMATES, trip: TRIP, members: 4, me: 'ben', nameOf });
  const place = (id: string) => x.places.find((p) => p.id === id)!;

  it('the group’s order: Borda points, first choices, your place for each', () => {
    expect(x.places.map((p) => [p.label, p.points, p.firsts, p.myRank, p.leading])).toEqual([
      ['Lisbon', 5, 1, 1, false],
      ['Porto, Portugal', 8, 2, 2, true],
      ['Seville', 3, 0, null, false],
    ]);
    expect(x.rule).toContain('With 3 places, a first choice scores 3 points, a second 2');
    expect(x.rule).toContain('Everyone’s vote counts the same');
  });

  it('a clear summary: who leads, by how much, and whether everyone can live with it', () => {
    expect(x.headline).toBe('Porto, Portugal leads with 8 points (first choice for 2 of 3), and it’s in everyone’s top 2');
    expect(x.consensus).toBe('strong');
    expect([x.voted, x.waiting]).toEqual([3, 1]);
  });

  it('estimates: the middle of what people said, per part, in the trip’s currency only', () => {
    const porto = place('opo');
    expect([porto.travel, porto.night, porto.day, porto.hours, porto.estimates]).toEqual([12000, 6000, 4500, 2.5, 2]);
    expect(porto.by.map((b) => [b.name, b.note])).toEqual([['Ben', null], ['Ana', 'Ryanair from Stansted']]);
    expect(porto.guideUrl).toBe('https://en.wikivoyage.org/wiki/Porto');
  });

  it('per person for the trip’s 4 days and 3 nights, against the budget per person', () => {
    expect([x.days, x.nights, x.lengthAssumed, x.budgetEach]).toEqual([4, 3, false, 50000]);
    // 120 + 3 × 60 + 4 × 45 = 480, of 500 each.
    expect(place('opo')).toMatchObject({ perPerson: 48000, missing: [], vsBudget: 2000 });
    // Only a night's stay known: the total says what's missing.
    expect(place('lis')).toMatchObject({ perPerson: 27000, missing: ['travel', 'day'], vsBudget: 23000 });
    expect(place('svq')).toMatchObject({ perPerson: null, missing: ['travel', 'night', 'day'], vsBudget: null, estimates: 0 });
  });

  it('a tie, a lead not everyone likes, and no votes yet', () => {
    const tie = compareDestinations({ poll: poll([['ana', 'opo', 1], ['ana', 'lis', 2], ['ben', 'lis', 1], ['ben', 'opo', 2]]), estimates: [], trip: TRIP, members: 2, me: 'ana', nameOf });
    expect([tie.headline, tie.consensus]).toEqual(['Tied: Lisbon and Porto, Portugal, 5 points each', 'tied']);

    const leaning = compareDestinations({
      poll: poll([['ana', 'opo', 1], ['ana', 'lis', 2], ['ana', 'svq', 3], ['ben', 'opo', 1], ['ben', 'lis', 2], ['cleo', 'svq', 1], ['cleo', 'lis', 2], ['cleo', 'opo', 3]]),
      estimates: [],
      trip: TRIP,
      members: 3,
      me: 'ana',
      nameOf,
    });
    expect([leaning.headline, leaning.consensus]).toEqual(['Porto, Portugal leads with 7 points (first choice for 2 of 3)', 'leaning']);

    const none = compareDestinations({ poll: poll([]), estimates: [], trip: TRIP, members: 3, me: 'ana', nameOf });
    expect([none.headline, none.consensus, none.waiting]).toEqual(['No votes yet', 'none', 3]);
  });

  it('without dates: the length the group chose, or an assumed one that says so; no budget, no comparison', () => {
    const chosen = compareDestinations({ poll: poll([]), estimates: ESTIMATES, trip: { base_currency: 'EUR', starts_on: null, ends_on: null, date_length: 7 }, members: 4, me: 'ana', nameOf });
    expect([chosen.days, chosen.nights, chosen.lengthAssumed]).toEqual([7, 6, false]);
    const assumed = compareDestinations({ poll: poll([]), estimates: ESTIMATES, trip: { base_currency: 'EUR', starts_on: null, ends_on: null }, members: 4, me: 'ana', nameOf });
    expect([assumed.days, assumed.nights, assumed.lengthAssumed, assumed.budgetEach]).toEqual([ASSUMED_DAYS, ASSUMED_DAYS - 1, true, null]);
    expect(assumed.places.every((p) => p.vsBudget === null)).toBe(true);
  });

  it('most first choices: said in the rule and the summary', () => {
    // Porto has 2 first choices of 3 voters; Lisbon 1.
    const firsts = compareDestinations({ poll: { ...poll(VOTES), count_rule: 'firsts' }, estimates: [], trip: TRIP, members: 4, me: 'ben', nameOf });
    expect(firsts.rule).toContain('Most first choices: everyone puts the places in order, and the place most people put first wins. A tie goes to the one with more points (with 3 places, a first choice scores 3 points');
    expect(firsts.headline).toBe('Porto, Portugal leads with 2 first choices of 3 (8 points), and it’s in everyone’s top 2');
    // A favourite that isn't everyone's: Lisbon first for 2, Porto everyone's second.
    const favourite: [string, string, number][] = [
      ['ana', 'lis', 1], ['ana', 'opo', 2], ['ana', 'svq', 3],
      ['ben', 'lis', 1], ['ben', 'opo', 2], ['ben', 'svq', 3],
      ['cleo', 'svq', 1], ['cleo', 'opo', 2], ['cleo', 'lis', 3],
    ];
    const byFirsts = compareDestinations({ poll: { ...poll(favourite), count_rule: 'firsts' }, estimates: [], trip: TRIP, members: 3, me: 'ana', nameOf });
    expect([byFirsts.headline, byFirsts.consensus]).toEqual(['Lisbon leads with 2 first choices of 3 (7 points)', 'leaning']);
    const byPoints = compareDestinations({ poll: poll(favourite), estimates: [], trip: TRIP, members: 3, me: 'ana', nameOf });
    expect(byPoints.rule).toMatch(/^Points for every place/);
    expect(byPoints.headline).toBe('Lisbon leads with 7 points (first choice for 2 of 3)');
    const tie = compareDestinations({ poll: { ...poll([['ana', 'opo', 1], ['ana', 'lis', 2], ['ben', 'lis', 1], ['ben', 'opo', 2]]), count_rule: 'firsts' }, estimates: [], trip: TRIP, members: 2, me: 'ana', nameOf });
    expect(tie.headline).toBe('Tied: Lisbon and Porto, Portugal, 1 first choice and 5 points each');
  });

  it('the middle value', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 4])).toBe(3);
    expect(median([1, 2])).toBe(2); // rounded: these are minor units
  });
});
