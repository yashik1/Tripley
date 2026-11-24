import { describe, expect, it } from 'vitest';

import { describeAudit } from '../../src/lib/audit';
import { csvCell, csvRow, decimal, exportFileName, tripCsv } from '../../src/lib/export';
import type { AuditEntry, Bill, Settlement } from '../../src/lib/types';

describe('CSV cells', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('Dinner')).toBe('Dinner');
    expect(csvCell('Fish, chips')).toBe('"Fish, chips"');
    expect(csvCell('The "good" place')).toBe('"The ""good"" place"');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(' padded ')).toBe('" padded "');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvRow(['a', 1, null, 'b,c'])).toBe('a,1,,"b,c"');
  });

  it('text that a spreadsheet would run as a formula stays text', () => {
    expect(csvCell('=HYPERLINK("http://evil.example","x")')).toBe(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(csvCell('+1 taxi')).toBe("'+1 taxi");
    expect(csvCell('-cheap lunch')).toBe("'-cheap lunch");
    expect(csvCell('@sum')).toBe("'@sum");
    expect(csvCell('\tTab')).toBe("'\tTab");
    // Plain numbers (amounts, a negative balance) stay numbers.
    expect(csvCell('-12.50')).toBe('-12.50');
    expect(csvCell(-5)).toBe('-5');
  });
});

describe('amounts', () => {
  it('minor units as a decimal in the currency', () => {
    expect(decimal(123450, 'EUR')).toBe('1234.50');
    expect(decimal(-5, 'USD')).toBe('-0.05');
    expect(decimal(0, 'USD')).toBe('0.00');
    expect(decimal(1200, 'JPY')).toBe('1200');
    expect(decimal(1234, 'KWD')).toBe('1.234');
  });

  it('a safe file name', () => {
    const at = new Date('2026-11-24T10:00:00Z');
    expect(exportFileName('Algarve villa', at)).toBe('Algarve villa 2026-11-24.csv');
    expect(exportFileName('Paris / Lyon: "the big one"?', at)).toBe('Paris Lyon the big one 2026-11-24.csv');
    expect(exportFileName('   ', at)).toBe('Trip 2026-11-24.csv');
  });
});

const bill = (over: Partial<Bill>): Bill => ({
  id: 'b',
  trip_id: 't',
  paid_by: 'ana',
  created_by: 'ana',
  title: 'Dinner',
  bill_date: '2026-11-20',
  currency: 'EUR',
  fx_rate: 1,
  split_mode: 'equal',
  subtotal_minor: 0,
  tax_minor: 0,
  service_minor: 0,
  tip_minor: 0,
  discount_minor: 0,
  total_minor: 9000,
  total_base_minor: 9000,
  receipt_path: null,
  source: 'manual',
  notes: null,
  kitty_id: null,
  fx_source: null,
  fx_locked_at: null,
  client_id: null,
  category: 'food',
  created_at: '2026-11-20T20:00:00Z',
  bill_shares: [],
  ...over,
});

describe('the trip file', () => {
  const people = [
    { id: 'ana', name: 'Ana Costa' },
    { id: 'ben', name: 'Ben, "the driver"' },
  ];
  const bills = [
    bill({
      id: 'b2',
      title: 'Villa',
      bill_date: '2026-11-21',
      category: 'stay',
      total_minor: 30000,
      total_base_minor: 30000,
      bill_shares: [
        { bill_id: 'b2', user_id: 'ana', amount_minor: 20000, amount_base_minor: 20000 },
        { bill_id: 'b2', user_id: 'gone', amount_minor: 10000, amount_base_minor: 10000 },
      ],
    }),
    bill({
      id: 'b1',
      title: '=1+1',
      bill_shares: [
        { bill_id: 'b1', user_id: 'ana', amount_minor: 4500, amount_base_minor: 4500 },
        { bill_id: 'b1', user_id: 'ben', amount_minor: 4500, amount_base_minor: 4500 },
      ],
      bill_payers: [
        { bill_id: 'b1', user_id: 'ana', amount_minor: 3000, amount_base_minor: 3000 },
        { bill_id: 'b1', user_id: 'ben', amount_minor: 6000, amount_base_minor: 6000 },
      ],
    }),
  ];
  const settlements: Settlement[] = [
    { id: 's', trip_id: 't', from_user: 'ben', to_user: 'ana', amount_base_minor: 1500, method: 'cash', note: null, status: 'confirmed', kitty_id: null, kitty_role: null, created_at: '2026-11-22T09:00:00Z', responded_at: null },
  ];
  const csv = tripCsv({
    tripName: 'Algarve',
    base: 'EUR',
    exportedAt: new Date('2026-11-24T10:05:00Z'),
    people,
    nameOf: () => 'Former member',
    bills,
    settlements,
    paid: new Map([['ana', 33000], ['ben', 6000]]),
    spent: new Map([['ana', 24500], ['ben', 4500], ['gone', 10000]]),
    net: new Map([['ana', 7000], ['ben', 3000], ['gone', -10000]]),
    plan: [{ from: 'gone', to: 'ana', amountMinor: 10000 }],
  });
  const lines = csv.replace(/^﻿/, '').split('\r\n');

  it('starts with a byte-order mark and uses CRLF line ends', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('bills oldest first, a column per person (and anyone who left), several payers named (largest first)', () => {
    const header = lines.indexOf('Bills') + 1;
    expect(lines[header]).toBe('Date,Title,Category,Paid by,Split,Currency,Amount,Amount (EUR),Ana Costa (EUR),"Ben, ""the driver"" (EUR)",Former member (EUR)');
    expect(lines[header + 1]).toBe(`2026-11-20,'=1+1,food,"Ben, ""the driver"" 60.00; Ana Costa 30.00",equal,EUR,90.00,90.00,45.00,45.00,`);
    expect(lines[header + 2]).toBe('2026-11-21,Villa,stay,Ana Costa,equal,EUR,300.00,300.00,200.00,,100.00');
    expect(lines[header + 3]).toBe(',Total,,,,,,390.00');
  });

  it('payments, balances and the fewest payments to settle', () => {
    expect(lines).toContain('2026-11-22,"Ben, ""the driver""",Ana Costa,15.00,Confirmed,Payment,cash,');
    expect(lines).toContain('Ana Costa,330.00,245.00,70.00');
    expect(lines).toContain('Former member,0.00,100.00,-100.00');
    expect(lines.slice(-2)).toEqual(['Former member,Ana Costa,100.00', '']);
  });
});

describe('history in words', () => {
  const nameOf = (id: string) => ({ me: 'You', ana: 'Ana', ben: 'Ben' })[id] ?? 'Former member';
  const entry = (over: Partial<AuditEntry>): AuditEntry => ({
    id: 1,
    trip_id: 't',
    actor: 'ana',
    entity: 'bill',
    entity_id: 'b',
    action: 'added',
    summary: {},
    at: '2026-11-24T10:00:00Z',
    ...over,
  });
  const say = (e: AuditEntry) => describeAudit(e, nameOf, 'me', 'EUR');

  it('bills: added, edited with what changed, deleted', () => {
    expect(say(entry({ summary: { title: 'Dinner', total_minor: 9000, currency: 'EUR' } })).title).toBe('Ana added “Dinner”');
    const edit = say(
      entry({
        action: 'changed',
        summary: {
          title: 'Dinner',
          total_minor: 9500,
          currency: 'EUR',
          changes: { title: ['Diner', 'Dinner'], total_minor: [9000, 9500], paid_by: ['ben', 'me'], split_mode: ['equal', 'percent'], category: ['other', 'food'] },
        },
      }),
    );
    expect(edit.title).toBe('Ana edited “Dinner”');
    expect(edit.detail?.split('\n')).toEqual([
      'Name: “Diner” → “Dinner”',
      expect.stringMatching(/^Amount: .*90.* → .*95/),
      'Paid by: Ben → You',
      'Split: equally → by percentage',
      'Category: Other → Food and drink',
    ]);
    expect(say(entry({ action: 'changed', summary: { title: 'Dinner', changes: {} } })).detail).toMatch(/who’s in the split/);
    expect(say(entry({ actor: null, action: 'deleted', summary: { title: 'Dinner', total_minor: 1, currency: 'EUR' } })).title).toBe('Someone deleted “Dinner”');
  });

  it('payments, with "you" in the middle of a sentence', () => {
    const p = { from: 'ben', to: 'me', amount_base_minor: 1500 };
    expect(say(entry({ entity: 'settlement', action: 'paid', actor: 'ben', summary: p })).title).toMatch(/^Ben paid you /);
    expect(say(entry({ entity: 'settlement', action: 'paid', actor: 'me', summary: p })).detail).toBe('Recorded by you');
    expect(say(entry({ entity: 'settlement', action: 'confirmed', actor: 'me', summary: p })).title).toMatch(/^You confirmed Ben’s payment of /);
    expect(say(entry({ entity: 'settlement', action: 'disputed', actor: 'ana', summary: { ...p, from: 'me', to: 'ana' } })).title).toMatch(/^Ana said your payment of .* didn’t arrive$/);
  });

  it('people: joined, left, removed, role', () => {
    expect(say(entry({ entity: 'member', action: 'joined', actor: 'ben', summary: { user: 'ben' } })).title).toBe('Ben joined the trip');
    expect(say(entry({ entity: 'member', action: 'left', actor: 'ben', summary: { user: 'ben' } })).title).toBe('Ben left the trip');
    expect(say(entry({ entity: 'member', action: 'left', actor: 'ana', summary: { user: 'ben' } })).title).toBe('Ana removed Ben');
    expect(say(entry({ entity: 'member', action: 'role', actor: 'ana', summary: { user: 'me', from: 'member', to: 'organizer' } })).title).toBe('Ana made you the organizer');
  });
});
