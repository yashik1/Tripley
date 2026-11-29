/**
 * The ways friends can pay you, as the Profile lists them: you add only the
 * ones you use, from a list grouped by country (your usual currency's country
 * first). Values are stored in profiles.payment_handles (see payment-links.ts).
 */
import type { PaymentHandles } from './payment-links';

export type PaymentRegion = 'India' | 'United States' | 'Europe & UK' | 'Brazil' | 'Thailand' | 'Anywhere';
export type PaymentMethodId = 'upi' | 'venmo' | 'zelle' | 'cashapp' | 'sepa' | 'monzo' | 'revolut' | 'wise' | 'pix' | 'promptpay' | 'paypal' | 'other';
export type PaymentField = { key: keyof PaymentHandles; label: string; placeholder: string };
export type PaymentMethod = { id: PaymentMethodId; name: string; hint: string; region: PaymentRegion; fields: PaymentField[] };

export const PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'upi', name: 'UPI', hint: 'Also opens PhonePe, Paytm and Google Pay', region: 'India', fields: [{ key: 'upi', label: 'UPI ID', placeholder: 'name@okhdfcbank' }] },
  { id: 'venmo', name: 'Venmo', hint: 'Your Venmo username', region: 'United States', fields: [{ key: 'venmo', label: 'Venmo username', placeholder: 'maya-r' }] },
  { id: 'zelle', name: 'Zelle', hint: 'The email or phone you use with Zelle', region: 'United States', fields: [{ key: 'zelle', label: 'Zelle email or phone', placeholder: 'maya@example.com' }] },
  { id: 'cashapp', name: 'Cash App', hint: 'Your $cashtag', region: 'United States', fields: [{ key: 'cashapp', label: 'Cash App $cashtag', placeholder: 'mayar' }] },
  {
    id: 'sepa',
    name: 'Bank transfer (IBAN)',
    hint: 'Friends scan a SEPA QR code in their banking app',
    region: 'Europe & UK',
    fields: [
      { key: 'iban', label: 'IBAN', placeholder: 'DE89 3704 0044 0532 0130 00' },
      { key: 'iban_name', label: 'Name on the bank account', placeholder: 'Maya Rao' },
    ],
  },
  { id: 'monzo', name: 'Monzo', hint: 'Your monzo.me username', region: 'Europe & UK', fields: [{ key: 'monzo', label: 'Monzo.me username', placeholder: 'mayar' }] },
  { id: 'revolut', name: 'Revolut', hint: 'Your Revolut @tag', region: 'Europe & UK', fields: [{ key: 'revolut', label: 'Revolut @tag', placeholder: 'mayar' }] },
  { id: 'wise', name: 'Wise', hint: 'Your Wise pay link name', region: 'Europe & UK', fields: [{ key: 'wise', label: 'Wise pay link name', placeholder: 'mayar' }] },
  { id: 'pix', name: 'Pix', hint: 'Email, +55 phone, CPF or random key', region: 'Brazil', fields: [{ key: 'pix', label: 'Pix key', placeholder: 'maria@example.com' }] },
  { id: 'promptpay', name: 'PromptPay', hint: 'Phone number or national ID', region: 'Thailand', fields: [{ key: 'promptpay', label: 'PromptPay phone or national ID', placeholder: '081 234 5678' }] },
  { id: 'paypal', name: 'PayPal', hint: 'Your PayPal.me username', region: 'Anywhere', fields: [{ key: 'paypal', label: 'PayPal.me username', placeholder: 'mayar' }] },
  { id: 'other', name: 'Other', hint: 'Bank details or anything else', region: 'Anywhere', fields: [{ key: 'other', label: 'How to pay you', placeholder: 'Account number, sort code…' }] },
];

const REGIONS: PaymentRegion[] = ['India', 'United States', 'Europe & UK', 'Brazil', 'Thailand', 'Anywhere'];

const CURRENCY_REGION: Record<string, PaymentRegion> = {
  INR: 'India',
  USD: 'United States',
  EUR: 'Europe & UK',
  GBP: 'Europe & UK',
  CHF: 'Europe & UK',
  SEK: 'Europe & UK',
  NOK: 'Europe & UK',
  DKK: 'Europe & UK',
  PLN: 'Europe & UK',
  BRL: 'Brazil',
  THB: 'Thailand',
};

export const paymentMethod = (id: PaymentMethodId) => PAYMENT_METHODS.find((m) => m.id === id) as PaymentMethod;

/** The country whose payment apps fit a currency, if we list any for it. */
export function regionForCurrency(code: string): PaymentRegion | null {
  return CURRENCY_REGION[code.toUpperCase()] ?? null;
}

/** The methods you've filled in, in list order. */
export function filledMethods(handles: PaymentHandles): PaymentMethodId[] {
  return PAYMENT_METHODS.filter((m) => m.fields.some((f) => (handles[f.key] ?? '').trim())).map((m) => m.id);
}

/**
 * The dropdown: methods not yet added, by country, your currency's country
 * first and "Anywhere" last.
 */
export function methodGroups(currency: string, added: readonly PaymentMethodId[]): { region: PaymentRegion; methods: PaymentMethod[] }[] {
  const first = regionForCurrency(currency);
  const order = first ? [first, ...REGIONS.filter((r) => r !== first)] : REGIONS;
  return order
    .map((region) => ({
      region,
      methods: PAYMENT_METHODS.filter((m) => m.region === region && !added.includes(m.id)),
    }))
    .filter((g) => g.methods.length > 0);
}

/** Removing a method clears everything it stored. */
export function withoutMethod(handles: PaymentHandles, id: PaymentMethodId): PaymentHandles {
  const out = { ...handles };
  for (const f of paymentMethod(id).fields) delete out[f.key];
  return out;
}
