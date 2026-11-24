/**
 * The trip budget and what bills were for. Pure functions: the bills tab and
 * the bill form use them, and tests/unit/budget.test.ts checks them.
 */

export const BILL_CATEGORIES = ['stay', 'transport', 'food', 'activities', 'shopping', 'other'] as const;
export type BillCategory = (typeof BILL_CATEGORIES)[number];

export const CATEGORY_INFO: Record<BillCategory, { label: string; emoji: string }> = {
  stay: { label: 'Stay', emoji: '🏨' },
  transport: { label: 'Getting around', emoji: '🚕' },
  food: { label: 'Food and drink', emoji: '🍽️' },
  activities: { label: 'Activities', emoji: '🎟️' },
  shopping: { label: 'Shopping', emoji: '🛍️' },
  other: { label: 'Other', emoji: '🧾' },
};

export function isBillCategory(v: unknown): v is BillCategory {
  return typeof v === 'string' && (BILL_CATEGORIES as readonly string[]).includes(v);
}

// The same words as the backfill in migration 20261208000000_trip_budget.sql.
const GUESSES: [BillCategory, RegExp][] = [
  ['stay', /(hotel|hostel|airbnb|apartment|flat|villa|room|booking\.com|stay|lodg|cabin|camp ?site|rent\b)/i],
  ['transport', /(taxi|uber|lyft|bolt|cab\b|train|metro|subway|tube|bus\b|tram|ferry|flight|plane|airline|fuel|petrol|gas station|parking|toll|car hire|car rental|scooter|bike)/i],
  ['food', /(dinner|lunch|breakfast|brunch|caf[eé]|coffee|restaurant|pizza|food|groceries|grocery|supermarket|snack|bar\b|drinks|beer|wine|bakery|gelato|ice cream|tapas|sushi)/i],
  ['activities', /(museum|tour|ticket|entry|admission|show|concert|park|zoo|aquarium|gallery|class|lesson|surf|ski pass|lift pass|spa|activity|excursion|boat trip)/i],
  ['shopping', /(shop|souvenir|market|gift|clothes|pharmacy|sunscreen)/i],
];

/** A best guess from the bill's name ("Taxi to the airport" → transport); "other" when nothing fits. */
export function guessCategory(title: string): BillCategory {
  for (const [category, re] of GUESSES) if (re.test(title)) return category;
  return 'other';
}

type BillLike = { total_base_minor: number; category?: string | null };

export type BudgetSummary = {
  /** Everything spent so far, in the trip's currency (minor units). */
  spent: number;
  budget: number | null;
  /** Budget left; negative when over. Null without a budget. */
  left: number | null;
  /** Spent as a share of the budget, 0–100+ (rounded). Null without a budget. */
  percent: number | null;
  over: boolean;
  /** The budget for each person (split evenly), and what was spent per person so far. */
  budgetPerPerson: number | null;
  spentPerPerson: number;
  /** Spent per category, largest first; categories with nothing spent are left out. */
  byCategory: { category: BillCategory; spent: number; percentOfSpent: number }[];
};

export function budgetSummary(bills: BillLike[], budget: number | null | undefined, members: number): BudgetSummary {
  const totals = new Map<BillCategory, number>();
  let spent = 0;
  for (const b of bills) {
    const amount = Math.max(0, Number(b.total_base_minor) || 0);
    const category = isBillCategory(b.category) ? b.category : 'other';
    totals.set(category, (totals.get(category) ?? 0) + amount);
    spent += amount;
  }
  const people = Math.max(1, members);
  const target = budget != null && Number(budget) > 0 ? Number(budget) : null;
  return {
    spent,
    budget: target,
    left: target === null ? null : target - spent,
    percent: target === null ? null : Math.round((spent / target) * 100),
    over: target !== null && spent > target,
    budgetPerPerson: target === null ? null : Math.round(target / people),
    spentPerPerson: Math.round(spent / people),
    byCategory: [...totals.entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1] || BILL_CATEGORIES.indexOf(a[0]) - BILL_CATEGORIES.indexOf(b[0]))
      .map(([category, v]) => ({ category, spent: v, percentOfSpent: spent > 0 ? Math.round((v / spent) * 100) : 0 })),
  };
}
