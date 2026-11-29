import { describe, expect, it } from 'vitest';

import type { PaymentHandles } from '@/lib/payment-links';
import { filledMethods, methodGroups, PAYMENT_METHODS, regionForCurrency, withoutMethod } from '@/lib/payment-methods';

describe('payment methods on the Profile', () => {
  it('covers every stored payment field exactly once', () => {
    const keys = PAYMENT_METHODS.flatMap((m) => m.fields.map((f) => f.key)).sort();
    const all: (keyof PaymentHandles)[] = ['upi', 'venmo', 'zelle', 'paypal', 'revolut', 'monzo', 'cashapp', 'wise', 'iban', 'iban_name', 'pix', 'promptpay', 'other'];
    expect(keys).toEqual([...all].sort());
  });

  it('shows only the methods you filled in (blank text doesn’t count)', () => {
    expect(filledMethods({})).toEqual([]);
    expect(filledMethods({ upi: 'maya@okhdfcbank', venmo: '  ', paypal: 'mayar' })).toEqual(['upi', 'paypal']);
    // The name on the account alone still shows the bank transfer, so it can be finished or removed.
    expect(filledMethods({ iban_name: 'Maya Rao' })).toEqual(['sepa']);
  });

  it('puts your currency’s country first and “Anywhere” last', () => {
    expect(regionForCurrency('inr')).toBe('India');
    expect(regionForCurrency('CAD')).toBeNull();
    expect(methodGroups('EUR', []).map((g) => g.region)).toEqual(['Europe & UK', 'India', 'United States', 'Brazil', 'Thailand', 'Anywhere']);
    expect(methodGroups('THB', []).map((g) => g.region)[0]).toBe('Thailand');
    expect(methodGroups('CAD', []).map((g) => g.region)).toEqual(['India', 'United States', 'Europe & UK', 'Brazil', 'Thailand', 'Anywhere']);
  });

  it('leaves out what you already added, and drops empty countries', () => {
    const groups = methodGroups('USD', ['venmo', 'zelle', 'cashapp']);
    expect(groups.map((g) => g.region)).not.toContain('United States');
    expect(groups.flatMap((g) => g.methods.map((m) => m.id))).not.toContain('venmo');
  });

  it('removing a method clears all of its fields', () => {
    expect(withoutMethod({ iban: 'DE89', iban_name: 'Maya', upi: 'm@ok' }, 'sepa')).toEqual({ upi: 'm@ok' });
  });
});
