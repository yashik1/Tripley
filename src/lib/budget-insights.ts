/**
 * Budget insights on the bills tab: what was spent each day of the trip,
 * where the spending is heading, what's left to spend each day, your share
 * against the budget, and what the stops still to come are expected to cost.
 * Pure: tests/unit/budget-insights.test.ts.
 *
 * Money is in the trip's currency (minor units), as on bills
 * (`total_base_minor`). Days are "YYYY-MM-DD" in the trip's time zone.
 */
import { convertMinor } from './currency';
import { windowDays } from './date-coordination';

export type InsightBill = { bill_date: string; total_base_minor: number; currency: string; fx_rate: number };
export type InsightStop = { id: string; day: string; cost_minor?: number | null; cost_currency?: string | null };

export type BudgetInsightsInput = {
  bills: InsightBill[];
  /** The group's budget for the whole trip, or null. */
  budget: number | null | undefined;
  members: number;
  startsOn: string | null;
  endsOn: string | null;
  today: string;
  /** The trip's currency. */
  base: string;
  /** Your share of every bill so far. */
  myShare: number;
  stops: InsightStop[];
  /** Stops you said you're not going to. */
  notGoing: ReadonlySet<string>;
};

export type DaySpend = { day: string; spent: number; bills: number };

export type BudgetInsights = {
  phase: 'before' | 'during' | 'after' | 'undated';
  tripDays: number | null;
  /** Each trip day so far (every day once the trip is over); none before it or without dates. */
  days: DaySpend[];
  /** Spent on bills dated before the first day (booked ahead) and after the last. */
  beforeTrip: number;
  afterTrip: number;
  /** The budget for an average day, after what was booked ahead: (budget − before − after) ÷ days. */
  dailyBudget: number | null;
  /** After the trip: the average spent per trip day. */
  averagePerDay: number | null;
  /**
   * During the trip, once a day has passed with spending: the average day so
   * far, and the total if each day still to come costs that much (or what's
   * already on it, if more). `vsBudget` is budget − forecast: negative is over.
   */
  pace: { perDay: number; daysCounted: number; forecast: number; vsBudget: number | null } | null;
  /** With a budget and money left, before or during the trip: what the group can spend each day to the end. */
  allowance: { perDay: number; perPerson: number; days: number } | null;
  /** Your share against an even split of the budget. */
  mine: { share: number; budgetEach: number | null; leftForYou: number | null };
  /**
   * What the stops still to come cost each (stop costs are per person), for
   * stops you haven't said no to: in the trip's currency, or converted at the
   * rate of the group's latest bill in that currency. Stops in a currency with
   * no bill yet are counted in `unconverted`, not guessed.
   */
  planned: { perPerson: number; stops: number; unconverted: number } | null;
};

export function budgetInsights(x: BudgetInsightsInput): BudgetInsights {
  const dated = !!x.startsOn && !!x.endsOn && x.startsOn <= x.endsOn;
  const phase: BudgetInsights['phase'] = !dated ? 'undated' : x.today < x.startsOn! ? 'before' : x.today > x.endsOn! ? 'after' : 'during';
  const tripDayList = dated ? windowDays(x.startsOn!, x.endsOn!) : [];
  const people = Math.max(1, Math.floor(x.members) || 1);
  const budget = x.budget != null && Number(x.budget) > 0 ? Number(x.budget) : null;

  const byDay = new Map<string, DaySpend>();
  let spent = 0;
  let beforeTrip = 0;
  let afterTrip = 0;
  for (const b of x.bills) {
    const amount = Math.max(0, Number(b.total_base_minor) || 0);
    spent += amount;
    if (!dated) continue;
    if (b.bill_date < x.startsOn!) beforeTrip += amount;
    else if (b.bill_date > x.endsOn!) afterTrip += amount;
    else {
      const d = byDay.get(b.bill_date) ?? { day: b.bill_date, spent: 0, bills: 0 };
      d.spent += amount;
      d.bills += 1;
      byDay.set(b.bill_date, d);
    }
  }
  const spentOn = (day: string) => byDay.get(day)?.spent ?? 0;

  const days =
    phase === 'during' || phase === 'after'
      ? tripDayList.filter((d) => phase === 'after' || d <= x.today).map((d) => byDay.get(d) ?? { day: d, spent: 0, bills: 0 })
      : [];

  const dailyBudget = budget !== null && dated ? positiveOrNull(Math.floor((budget - beforeTrip - afterTrip) / tripDayList.length)) : null;

  const averagePerDay = phase === 'after' && tripDayList.length ? Math.round(tripDayList.reduce((a, d) => a + spentOn(d), 0) / tripDayList.length) : null;

  let pace: BudgetInsights['pace'] = null;
  if (phase === 'during') {
    const past = tripDayList.filter((d) => d < x.today);
    const pastSpent = past.reduce((a, d) => a + spentOn(d), 0);
    if (past.length > 0 && pastSpent > 0) {
      const perDay = Math.round(pastSpent / past.length);
      const forecast = beforeTrip + afterTrip + tripDayList.reduce((a, d) => a + (d < x.today ? spentOn(d) : Math.max(spentOn(d), perDay)), 0);
      pace = { perDay, daysCounted: past.length, forecast, vsBudget: budget === null ? null : budget - forecast };
    }
  }

  let allowance: BudgetInsights['allowance'] = null;
  if (budget !== null && (phase === 'before' || phase === 'during')) {
    const left = budget - spent;
    const daysAhead = phase === 'before' ? tripDayList.length : tripDayList.filter((d) => d >= x.today).length;
    if (left > 0 && daysAhead > 0) {
      const perDay = Math.floor(left / daysAhead);
      allowance = { perDay, perPerson: Math.floor(perDay / people), days: daysAhead };
    }
  }

  const budgetEach = budget === null ? null : Math.round(budget / people);
  const mine = { share: Math.max(0, x.myShare), budgetEach, leftForYou: budgetEach === null ? null : budgetEach - Math.max(0, x.myShare) };

  return { phase, tripDays: dated ? tripDayList.length : null, days, beforeTrip, afterTrip, dailyBudget, averagePerDay, pace, allowance, mine, planned: plannedAhead(x) };
}

function positiveOrNull(n: number): number | null {
  return n > 0 ? n : null;
}

/** Stop costs still to come, per person (see BudgetInsights.planned). */
function plannedAhead(x: BudgetInsightsInput): BudgetInsights['planned'] {
  // The latest bill in each currency gives the rate the group actually paid.
  const rates = new Map<string, { date: string; rate: number }>();
  for (const b of x.bills) {
    const cur = b.currency?.toUpperCase();
    if (!cur || cur === x.base || !(b.fx_rate > 0)) continue;
    const seen = rates.get(cur);
    if (!seen || b.bill_date > seen.date) rates.set(cur, { date: b.bill_date, rate: b.fx_rate });
  }
  let perPerson = 0;
  let stops = 0;
  let unconverted = 0;
  for (const s of x.stops) {
    if (s.day < x.today || x.notGoing.has(s.id)) continue;
    const cost = Number(s.cost_minor);
    const cur = s.cost_currency?.toUpperCase();
    if (!cur || !(cost > 0)) continue;
    if (cur === x.base) {
      perPerson += cost;
      stops += 1;
    } else {
      const r = rates.get(cur);
      if (r) {
        perPerson += convertMinor(cost, cur, x.base, r.rate);
        stops += 1;
      } else unconverted += 1;
    }
  }
  return stops || unconverted ? { perPerson, stops, unconverted } : null;
}

/** The day to show first in the chart: today during the trip, else the day the most was spent. */
export function defaultDay(insights: Pick<BudgetInsights, 'phase' | 'days'>, today: string): string | null {
  if (!insights.days.length) return null;
  if (insights.phase === 'during' && insights.days.some((d) => d.day === today)) return today;
  return insights.days.reduce((best, d) => (d.spent > best.spent ? d : best), insights.days[0]).day;
}
