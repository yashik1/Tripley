/** "Needs you" on the trip overview, and the overview's layout per phase (src/lib/attention.ts). */
import { describe, expect, it } from 'vitest';

import { attentionItems, overviewLayout, type AttentionInput } from '../../src/lib/attention';
import { formatMoney } from '../../src/lib/currency';

const NOW = Date.parse('2026-12-03T10:00:00Z');
const names: Record<string, string> = { ana: 'Ana', ben: 'Ben', cleo: 'Cleo' };

function input(over: Partial<AttentionInput> = {}): AttentionInput {
  return {
    tripId: 't1',
    me: 'ana',
    today: '2026-12-03',
    now: NOW,
    phase: 'upcoming',
    active: true,
    trip: { date_window_start: null, starts_on: '2026-12-10', base_currency: 'EUR' },
    polls: [],
    items: [],
    rsvps: [],
    availability: [],
    bookings: [],
    settlements: [],
    tasks: [],
    bedMissing: false,
    myNetMinor: 0,
    nameOf: (id) => names[id] ?? 'Friend',
    ...over,
  };
}

const poll = (id: string, voters: string[], extra: Partial<AttentionInput['polls'][number]> = {}) => ({
  id,
  question: `Question ${id}?`,
  closed_at: null,
  closes_at: null,
  poll_votes: voters.map((u) => ({ user_id: u, option_id: 'o1' })),
  ...extra,
});
const booking = (over: Partial<AttentionInput['bookings'][number]>) => ({ id: 'b1', title: 'Hotel Sol', needs_review: false, created_by: 'ana', cancel_by: null, traveller_ids: [], ...over });
const settlement = (over: Partial<AttentionInput['settlements'][number]>) => ({ id: 's1', from_user: 'ben', to_user: 'ana', status: 'paid' as const, amount_base_minor: 2500, responded_at: null, ...over });

describe('needs you', () => {
  it('nothing to do: an empty list', () => {
    expect(attentionItems(input())).toEqual([]);
  });

  it('polls you haven’t voted in: one opens the poll, several open the list; closed ones don’t count', () => {
    const one = attentionItems(input({ polls: [poll('p1', ['ben']), poll('p2', ['ana']), poll('p3', [], { closed_at: '2026-12-01T00:00:00Z' })] }));
    expect(one).toEqual([{ kind: 'vote', title: 'Vote: Question p1?', detail: null, href: '/trip/t1/poll/p1', urgent: false }]);

    const two = attentionItems(input({ polls: [poll('p1', []), poll('p2', [], { closes_at: '2026-12-04T09:00:00Z' })] }));
    expect(two[0]).toMatchObject({ kind: 'vote', title: '2 polls waiting for your vote', href: '/trip/t1/polls', urgent: true, detail: '“Question p2?” closes soon' });
  });

  it('plans in the next two weeks you haven’t answered, not your own, and none on an ended trip', () => {
    const items = [
      { id: 'i1', day: '2026-12-04', title: 'Museum', created_by: 'ben' },
      { id: 'i2', day: '2026-12-05', title: 'Dinner', created_by: 'ben' },
      { id: 'i3', day: '2026-12-05', title: 'My walk', created_by: 'ana' },
      { id: 'i4', day: '2026-12-30', title: 'Far away', created_by: 'ben' },
      { id: 'i5', day: '2026-12-01', title: 'Past', created_by: 'ben' },
    ];
    const rsvps = [{ item_id: 'i2', user_id: 'ana', status: 'going' as const }];
    expect(attentionItems(input({ items, rsvps }))).toEqual([
      { kind: 'rsvp', title: 'Are you in? Museum', detail: 'Tomorrow', href: '/trip/t1/plan/i1', urgent: true },
    ]);
    const several = attentionItems(input({ items, rsvps: [] }));
    expect(several[0]).toMatchObject({ title: '2 plans need your answer', detail: 'First: Museum, tomorrow', href: '/trip/t1/plan' });
    expect(attentionItems(input({ items, active: false, phase: 'completed' }))).toEqual([]);
  });

  it('payments: confirming one sent to you comes first; a recent “not received” is shown for a week', () => {
    const list = attentionItems(
      input({
        polls: [poll('p1', [])],
        settlements: [
          settlement({}),
          settlement({ id: 's2', from_user: 'ana', to_user: 'cleo', status: 'disputed', amount_base_minor: 1000, responded_at: '2026-12-01T00:00:00Z' }),
          settlement({ id: 's3', from_user: 'ana', to_user: 'ben', status: 'disputed', responded_at: '2026-11-01T00:00:00Z' }),
          settlement({ id: 's4', status: 'confirmed' }),
        ],
      }),
    );
    expect(list.map((x) => x.kind)).toEqual(['confirm_payment', 'payment_disputed', 'vote']);
    expect(list[0]).toMatchObject({ title: `Did Ben pay you ${formatMoney(2500, 'EUR')}?`, href: '/trip/t1/balances', urgent: true });
    expect(list[1].title).toBe(`Cleo hasn’t received your ${formatMoney(1000, 'EUR')}`);
    const two = attentionItems(input({ settlements: [settlement({}), settlement({ id: 's2', from_user: 'cleo' })] }));
    expect(two[0].title).toBe('2 payments to confirm');
  });

  it('free cancellation ending within 3 days, only for your bookings or ones you’re on', () => {
    const list = attentionItems(
      input({
        bookings: [
          booking({ id: 'b1', title: 'Hotel Sol', cancel_by: '2026-12-04' }),
          booking({ id: 'b2', title: 'Train', created_by: 'ben', traveller_ids: ['ana'], cancel_by: '2026-12-06' }),
          booking({ id: 'b3', title: 'Ben’s flight', created_by: 'ben', cancel_by: '2026-12-04' }),
          booking({ id: 'b4', title: 'Later', cancel_by: '2026-12-20' }),
        ],
      }),
    );
    expect(list).toEqual([
      { kind: 'cancel_by', title: 'Free cancellation ends tomorrow: Hotel Sol', detail: 'and 1 more booking', href: '/trip/t1/bookings', urgent: true },
    ]);
  });

  it('dates to tick, emailed bookings to check, your tasks and your bed', () => {
    const list = attentionItems(
      input({
        phase: 'planning',
        trip: { date_window_start: '2027-01-01', starts_on: null, base_currency: 'EUR' },
        bookings: [booking({ needs_review: true }), booking({ id: 'b2', needs_review: true, created_by: 'ben' })],
        tasks: [
          { kind: 'group', assignee_id: 'ana', done: false, title: 'Book the car' },
          { kind: 'group', assignee_id: 'ana', done: true, title: 'Done already' },
          { kind: 'group', assignee_id: 'ben', done: false, title: 'Not mine' },
          { kind: 'packing', assignee_id: 'ana', done: false, title: 'Socks' },
        ],
        bedMissing: true,
      }),
    );
    expect(list.map((x) => [x.kind, x.title, x.href])).toEqual([
      ['dates', 'When can you go? Tick your days', '/trip/t1/dates'],
      ['review_booking', 'Check the booking from your email: Hotel Sol', '/trip/t1/bookings'],
      ['my_tasks', 'To do: Book the car', '/trip/t1/prepare'],
      ['pick_bed', 'Pick your bed', '/trip/t1/stays'],
    ]);
    // Once you've ticked a day, dates drop off.
    expect(attentionItems(input({ trip: { date_window_start: '2027-01-01', starts_on: null, base_currency: 'EUR' }, availability: [{ user_id: 'ana' }] }))).toEqual([]);
  });

  it('after the trip: settle up if you owe; owed to you is not a task', () => {
    expect(attentionItems(input({ phase: 'completed', active: false, myNetMinor: -1250 }))).toEqual([
      { kind: 'settle_up', title: `Settle up: you owe ${formatMoney(1250, 'EUR')}`, detail: null, href: '/trip/t1/balances', urgent: false },
    ]);
    expect(attentionItems(input({ phase: 'completed', active: false, myNetMinor: 900 }))).toEqual([]);
    expect(attentionItems(input({ phase: 'ongoing', myNetMinor: -1250 }))).toEqual([]);
  });
});

describe('the overview in each phase', () => {
  it('offers planning before, the day’s essentials during, and money and memories after', () => {
    expect(overviewLayout('planning', { active: true, pickingDates: true }).actions).toEqual(['dates', 'plan', 'invite', 'pin']);
    expect(overviewLayout('planning', { active: true, pickingDates: false }).sections[0]).toBe('progress');
    expect(overviewLayout('upcoming', { active: true, pickingDates: false })).toEqual({
      actions: ['plan', 'prepare', 'bill', 'invite'],
      sections: ['next', 'prepare', 'progress', 'safety', 'share'],
    });
    expect(overviewLayout('ongoing', { active: true, pickingDates: false }).actions).toEqual(['bill', 'post', 'whos_where', 'safety']);
    expect(overviewLayout('completed', { active: false, pickingDates: false })).toEqual({
      actions: ['settle', 'memories', 'share', 'bill'],
      sections: ['memories', 'share', 'next'],
    });
  });

  it('an archived trip that isn’t over offers no actions', () => {
    expect(overviewLayout('upcoming', { active: false, pickingDates: false }).actions).toEqual([]);
  });
});
