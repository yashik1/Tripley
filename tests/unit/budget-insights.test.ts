/** Budget insights on the bills tab (src/lib/budget-insights.ts). */
import { describe, expect, it } from 'vitest';

import { budgetInsights, defaultDay, type BudgetInsightsInput } from '../../src/lib/budget-insights';

const bill = (bill_date: string, total_base_minor: number, currency = 'EUR', fx_rate = 1) => ({ bill_date, total_base_minor, currency, fx_rate });

// A five-day trip, 1–5 December, four people, a €1,000 budget; today is the 3rd.
const BILLS = [
  bill('2026-11-20', 40000), // the flat, booked ahead
  bill('2026-12-01', 6000),
  bill('2026-12-01', 4000),
  bill('2026-12-02', 14000),
  bill('2026-12-03', 3000), // today so far
  bill('2026-12-05', 5000), // a tour paid ahead for the last day
  bill('2026-12-10', 1000), // something settled after
];

function input(over: Partial<BudgetInsightsInput> = {}): BudgetInsightsInput {
  return {
    bills: BILLS,
    budget: 100000,
    members: 4,
    startsOn: '2026-12-01',
    endsOn: '2026-12-05',
    today: '2026-12-03',
    base: 'EUR',
    myShare: 18000,
    stops: [],
    notGoing: new Set(),
    ...over,
  };
}

describe('budget insights during the trip', () => {
  const x = budgetInsights(input());

  it('each day so far, with what was booked ahead and after kept apart', () => {
    expect(x.phase).toBe('during');
    expect(x.tripDays).toBe(5);
    expect(x.days).toEqual([
      { day: '2026-12-01', spent: 10000, bills: 2 },
      { day: '2026-12-02', spent: 14000, bills: 1 },
      { day: '2026-12-03', spent: 3000, bills: 1 },
    ]);
    expect(x.beforeTrip).toBe(40000);
    expect(x.afterTrip).toBe(1000);
    // (1000 − 400 − 10) ÷ 5 days
    expect(x.dailyBudget).toBe(11800);
  });

  it('the pace of the days that are over, and where it leads', () => {
    // €240 over two full days: €120 a day. Today and the 4th count €120 each;
    // the 5th already has €50 on it, so €120 too. 400 + 10 + 100 + 140 + 3 × 120 = 1,010.
    expect(x.pace).toEqual({ perDay: 12000, daysCounted: 2, forecast: 101000, vsBudget: -1000 });
  });

  it('what’s left to spend each day from today, and each', () => {
    // €1,000 − €730 spent = €270 over 3 days (today included) = €90 a day, €22.50 each.
    expect(x.allowance).toEqual({ perDay: 9000, perPerson: 2250, days: 3 });
  });

  it('your share against an even split of the budget', () => {
    expect(x.mine).toEqual({ share: 18000, budgetEach: 25000, leftForYou: 7000 });
  });

  it('no pace on the first day, or when nothing was spent on the days that are over', () => {
    expect(budgetInsights(input({ today: '2026-12-01' })).pace).toBeNull();
    expect(budgetInsights(input({ bills: [bill('2026-11-20', 40000), bill('2026-12-03', 3000)] })).pace).toBeNull();
  });

  it('no budget: a pace with nothing to compare, and no daily allowance', () => {
    const y = budgetInsights(input({ budget: null }));
    expect(y.pace).toMatchObject({ forecast: 101000, vsBudget: null });
    expect(y.allowance).toBeNull();
    expect(y.dailyBudget).toBeNull();
    expect(y.mine).toEqual({ share: 18000, budgetEach: null, leftForYou: null });
  });

  it('over budget: nothing left to share out per day', () => {
    expect(budgetInsights(input({ budget: 70000 })).allowance).toBeNull();
  });
});

describe('before and after the trip, and without dates', () => {
  it('before: the whole budget left over every day of the trip; no days yet', () => {
    const x = budgetInsights(input({ today: '2026-11-25', bills: [bill('2026-11-20', 40000)] }));
    expect(x.phase).toBe('before');
    expect(x.days).toEqual([]);
    expect(x.pace).toBeNull();
    expect(x.allowance).toEqual({ perDay: 12000, perPerson: 3000, days: 5 });
  });

  it('after: every day, and the average day', () => {
    const x = budgetInsights(input({ today: '2026-12-08' }));
    expect(x.phase).toBe('after');
    expect(x.days.map((d) => d.spent)).toEqual([10000, 14000, 3000, 0, 5000]);
    expect(x.averagePerDay).toBe(6400);
    expect(x.allowance).toBeNull();
    expect(x.pace).toBeNull();
  });

  it('no dates: only your share', () => {
    const x = budgetInsights(input({ startsOn: null, endsOn: null }));
    expect(x).toMatchObject({ phase: 'undated', tripDays: null, days: [], dailyBudget: null, allowance: null, pace: null, beforeTrip: 0 });
    expect(x.mine.leftForYou).toBe(7000);
  });

  it('nobody listed still divides by one', () => {
    expect(budgetInsights(input({ members: 0 })).mine.budgetEach).toBe(100000);
  });
});

describe('stops still to come', () => {
  const stop = (id: string, day: string, cost_minor: number | null, cost_currency: string | null) => ({ id, day, cost_minor, cost_currency });

  it('per person, from today on, leaving out the ones you said no to', () => {
    const x = budgetInsights(
      input({
        stops: [
          stop('museum', '2026-12-04', 1500, 'EUR'),
          stop('yesterday', '2026-12-02', 999, 'EUR'),
          stop('skipped', '2026-12-05', 700, 'EUR'),
          stop('free', '2026-12-05', null, null),
          stop('today', '2026-12-03', 500, 'EUR'),
        ],
        notGoing: new Set(['skipped']),
      }),
    );
    expect(x.planned).toEqual({ perPerson: 2000, stops: 2, unconverted: 0 });
  });

  it('other currencies at the rate of the group’s latest bill in them; none to go on, not guessed', () => {
    const x = budgetInsights(
      input({
        bills: [...BILLS, bill('2026-12-01', 800, 'USD', 0.8), bill('2026-12-02', 900, 'USD', 0.9), bill('2026-12-02', 62, 'JPY', 0.0062)],
        stops: [stop('boat', '2026-12-04', 2000, 'USD'), stop('ramen', '2026-12-04', 3000, 'JPY'), stop('show', '2026-12-05', 4000, 'GBP')],
      }),
    );
    // $20 × 0.9 = €18; ¥3,000 × 0.0062 = €18.60 (yen have no minor unit); no pound bill.
    expect(x.planned).toEqual({ perPerson: 1800 + 1860, stops: 2, unconverted: 1 });
  });

  it('nothing priced ahead: nothing to say', () => {
    expect(budgetInsights(input({ stops: [stop('free', '2026-12-04', null, null)] })).planned).toBeNull();
  });
});

describe('the day the chart opens on', () => {
  it('today during the trip, the biggest day after it, none before', () => {
    expect(defaultDay(budgetInsights(input()), '2026-12-03')).toBe('2026-12-03');
    expect(defaultDay(budgetInsights(input({ today: '2026-12-08' })), '2026-12-08')).toBe('2026-12-02');
    expect(defaultDay(budgetInsights(input({ today: '2026-11-25' })), '2026-11-25')).toBeNull();
  });
});
