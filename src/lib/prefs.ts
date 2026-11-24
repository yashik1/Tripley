/**
 * What people want from a trip: the choices, and the group's answers in
 * words. Pure, for the app and its tests.
 */
import { formatMoney } from './currency';
import type { PrefsSummary } from './types';

export const INTERESTS = [
  { value: 'food', label: 'Food', emoji: '🍜' },
  { value: 'culture', label: 'Culture', emoji: '🎭' },
  { value: 'history', label: 'History', emoji: '🏛️' },
  { value: 'nature', label: 'Nature', emoji: '🌿' },
  { value: 'hiking', label: 'Hiking', emoji: '🥾' },
  { value: 'beach', label: 'Beach', emoji: '🏖️' },
  { value: 'nightlife', label: 'Nightlife', emoji: '🌙' },
  { value: 'shopping', label: 'Shopping', emoji: '🛍️' },
  { value: 'art', label: 'Art', emoji: '🎨' },
  { value: 'sports', label: 'Sports', emoji: '⚽' },
  { value: 'relaxing', label: 'Relaxing', emoji: '🧘' },
  { value: 'photography', label: 'Photography', emoji: '📷' },
] as const;
export type Interest = (typeof INTERESTS)[number]['value'];
export const interestInfo = (v: string) => INTERESTS.find((i) => i.value === v);

export const PACES = [
  { value: 'relaxed', label: 'Relaxed', detail: 'One or two things a day' },
  { value: 'balanced', label: 'Balanced', detail: 'A few things, with breaks' },
  { value: 'packed', label: 'Packed', detail: 'See as much as we can' },
] as const;
export type Pace = (typeof PACES)[number]['value'];

/** The group's answers as short lines for the People tab. */
export function summaryLines(s: PrefsSummary, currency: string): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  if (s.budget) {
    out.push({
      label: 'Budget per person',
      text: `${formatMoney(s.budget.min, currency)} to ${formatMoney(s.budget.max, currency)} (middle ${formatMoney(s.budget.median, currency)})`,
    });
  } else if (s.budget_count > 0) {
    out.push({ label: 'Budget per person', text: `Shown once 3 people have given one (${s.budget_count} so far)` });
  }
  if (s.interests.length) {
    out.push({
      label: 'Most wanted',
      text: s.interests
        .slice(0, 5)
        .map((i) => `${interestInfo(i.interest)?.emoji ?? ''} ${interestInfo(i.interest)?.label ?? i.interest} ×${i.count}`.trim())
        .join(' · '),
    });
  }
  const paces = PACES.filter((p) => (s.pace[p.value] ?? 0) > 0).map((p) => `${p.label} ×${s.pace[p.value]}`);
  if (paces.length) out.push({ label: 'Pace', text: paces.join(' · ') });
  if (s.diets.length) out.push({ label: 'Food needs', text: s.diets.join(', ') });
  if (s.access.length) out.push({ label: 'Access needs', text: s.access.join('; ') });
  return out;
}

/** "Waiting for: Ana, Ben and 2 more" (first names), or null when nobody is. */
export function waitingFor(ids: string[], nameOf: (id: string) => string, max = 4): string | null {
  if (!ids.length) return null;
  const names = ids.slice(0, max).map((id) => nameOf(id).split(/\s+/)[0]);
  const more = ids.length - names.length;
  return `Waiting for: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}
