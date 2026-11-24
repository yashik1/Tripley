import { describe, expect, it } from 'vitest';

import { summaryLines, waitingFor } from '../../src/lib/prefs';
import { groupText, planPrompt, type PlanContext } from '../../supabase/functions/_shared/plan-draft.ts';
import type { PrefsSummary } from '../../src/lib/types';

const summary: PrefsSummary = {
  members: 4,
  answered: 3,
  waiting: ['d'],
  budget_count: 3,
  budget: { min: 40000, median: 60000, max: 90000 },
  interests: [
    { interest: 'food', count: 3 },
    { interest: 'beach', count: 2 },
  ],
  pace: { relaxed: 2, balanced: 1 },
  diets: ['vegetarian'],
  access: ['step-free routes'],
};

describe('the group’s answers in words', () => {
  it('budget range, top interests, pace and needs, without names', () => {
    const lines = summaryLines(summary, 'EUR');
    expect(lines.map((l) => l.label)).toEqual(['Budget per person', 'Most wanted', 'Pace', 'Food needs', 'Access needs']);
    expect(lines[0].text).toMatch(/400.*to.*900.*middle.*600/);
    expect(lines[1].text).toBe('🍜 Food ×3 · 🏖️ Beach ×2');
    expect(lines[2].text).toBe('Relaxed ×2 · Balanced ×1');
  });

  it('no budget range until three people gave one', () => {
    const lines = summaryLines({ ...summary, budget: null, budget_count: 2 }, 'EUR');
    expect(lines[0].text).toBe('Shown once 3 people have given one (2 so far)');
    expect(summaryLines({ ...summary, budget: null, budget_count: 0, interests: [], pace: {}, diets: [], access: [] }, 'EUR')).toEqual([]);
  });

  it('who hasn’t answered, by first name', () => {
    const names: Record<string, string> = { a: 'Ana Costa', b: 'Ben Ortiz', c: 'Cleo Park', d: 'Dev Rao', e: 'Eli Moss' };
    expect(waitingFor([], (id) => names[id])).toBeNull();
    expect(waitingFor(['a', 'b'], (id) => names[id])).toBe('Waiting for: Ana, Ben');
    expect(waitingFor(['a', 'b', 'c', 'd', 'e'], (id) => names[id])).toBe('Waiting for: Ana, Ben, Cleo, Dev and 1 more');
  });
});

describe('the AI plan draft gets the totals, never names', () => {
  it('one line from the summary', () => {
    const text = groupText({ ...summary, pace: { relaxed: 2, balanced: 1 } }, 'EUR');
    expect(text).toBe(
      '3 of 4 people said: interests: food (3), beach (2); pace: relaxed (2), balanced (1); budget per person for the whole trip: 400 to 900 EUR (middle 600); food needs: vegetarian; access needs: step-free routes',
    );
    expect(groupText({ ...summary, budget: { min: 40000, median: 60000, max: 90000 } }, 'JPY')).toContain('40000 to 90000 JPY');
    expect(groupText({ ...summary, answered: 0 }, 'EUR')).toBeNull();
    expect(groupText(null, 'EUR')).toBeNull();
  });

  it('goes in the prompt with the trip’s data, as information', () => {
    const ctx: PlanContext = {
      trip: { name: 'Goa', destination: 'Goa, India', starts_on: '2026-12-01', ends_on: '2026-12-03' },
      ideas: [],
      decided: [],
      stops: [],
      bookings: [],
      group: groupText(summary, 'EUR'),
    };
    const p = planPrompt(ctx, ['2026-12-01'], 'relaxed', null);
    expect(p).toContain('What the group wants (their preferences): 3 of 4 people said: interests: food (3)');
    expect(p).toContain('Respect the group’s food and access needs'.replace('’', "'"));
    expect(p.indexOf('What the group wants')).toBeGreaterThan(p.indexOf('<trip>'));
    expect(p.indexOf('What the group wants')).toBeLessThan(p.indexOf('</trip>'));
    expect(planPrompt({ ...ctx, group: null }, ['2026-12-01'], 'relaxed', null)).toContain('What the group wants (their preferences): not given');
  });
});
