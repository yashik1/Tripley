import { describe, expect, it } from 'vitest';

import { budgetSummary, guessCategory, isBillCategory } from '../../src/lib/budget';

describe('bill categories', () => {
  it('guesses from the bill’s name', () => {
    expect(guessCategory('Alfama flat, 3 nights')).toBe('stay');
    expect(guessCategory('Hotel Avenida')).toBe('stay');
    expect(guessCategory('Taxi to the airport')).toBe('transport');
    expect(guessCategory('TP1350 flight')).toBe('transport');
    expect(guessCategory('Dinner at Majestic')).toBe('food');
    expect(guessCategory('Café da manhã')).toBe('food');
    expect(guessCategory('Oceanário tickets')).toBe('activities');
    expect(guessCategory('Souvenirs')).toBe('shopping');
    expect(guessCategory('Misc')).toBe('other');
    // Whole words where it matters: "bus" not in "business", "bar" not in "barbecue".
    expect(guessCategory('Business lounge')).toBe('other');
  });

  it('only the six categories are categories', () => {
    expect(isBillCategory('food')).toBe(true);
    expect(isBillCategory('casino')).toBe(false);
    expect(isBillCategory(null)).toBe(false);
  });
});

describe('budget summary', () => {
  const bills = [
    { total_base_minor: 600_00, category: 'stay' },
    { total_base_minor: 90_00, category: 'food' },
    { total_base_minor: 60_00, category: 'food' },
    { total_base_minor: 50_00, category: 'transport' },
    { total_base_minor: 0, category: 'shopping' },
    { total_base_minor: 20_00, category: 'mystery' },
  ];

  it('spent against the budget, per person and by category', () => {
    expect(budgetSummary(bills, 1000_00, 4)).toEqual({
      spent: 820_00,
      budget: 1000_00,
      left: 180_00,
      percent: 82,
      over: false,
      budgetPerPerson: 250_00,
      spentPerPerson: 205_00,
      byCategory: [
        { category: 'stay', spent: 600_00, percentOfSpent: 73 },
        { category: 'food', spent: 150_00, percentOfSpent: 18 },
        { category: 'transport', spent: 50_00, percentOfSpent: 6 },
        { category: 'other', spent: 20_00, percentOfSpent: 2 },
      ],
    });
  });

  it('over budget; no budget; no bills', () => {
    expect(budgetSummary(bills, 500_00, 2)).toMatchObject({ left: -320_00, percent: 164, over: true });
    expect(budgetSummary(bills, null, 2)).toMatchObject({ budget: null, left: null, percent: null, over: false, budgetPerPerson: null, spentPerPerson: 410_00 });
    expect(budgetSummary([], 100_00, 0)).toMatchObject({ spent: 0, percent: 0, budgetPerPerson: 100_00, byCategory: [] });
  });
});
