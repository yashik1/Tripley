/**
 * Exact, percentage and share splits, and bills paid by several people
 * (migrations 20261213000000_split_modes_enum, 20261213000100_split_modes_payers).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, outsider: string, trip: string;

type Share = { user_id: string; amount_minor: number; input?: number };
function bill(mode: string, shares: Share[], extra: Record<string, unknown> = {}) {
  const total = shares.reduce((a, s) => a + s.amount_minor, 0);
  return JSON.stringify({
    trip_id: trip,
    paid_by: ana,
    title: 'Dinner',
    currency: 'EUR',
    split_mode: mode,
    total_minor: total,
    total_base_minor: total,
    items: [],
    shares: shares.map((s) => ({ ...s, amount_base_minor: s.amount_minor })),
    ...extra,
  });
}
const save = (who: string, payload: string) => as(db, who, (q) => q('select public.save_bill($1) as id', [payload])).then((r) => r.rows[0].id as string);
const net = async () =>
  Object.fromEntries((await db.query('select user_id, net_minor from public.trip_net_balances($1)', [trip])).rows.map((r) => [r.user_id, Number(r.net_minor)]));

beforeAll(async () => {
  db = await startDb('tripley_split_payers');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, ana, [ben, cleo], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('more ways to split', () => {
  it('exact amounts: saved with what each person typed', async () => {
    const id = await save(ana, bill('exact', [{ user_id: ana, amount_minor: 1500, input: 1500 }, { user_id: ben, amount_minor: 4500, input: 4500 }]));
    expect((await db.query('select split_mode from public.bills where id = $1', [id])).rows[0].split_mode).toBe('exact');
    const shares = (await db.query('select user_id, amount_minor, input from public.bill_shares where bill_id = $1 order by amount_minor', [id])).rows;
    expect(shares.map((s) => [s.user_id, Number(s.amount_minor), Number(s.input)])).toEqual([
      [ana, 1500, 1500],
      [ben, 4500, 4500],
    ]);
  });

  it('percentages must add up to 100%', async () => {
    const ok = bill('percent', [{ user_id: ana, amount_minor: 2000, input: 3333 }, { user_id: ben, amount_minor: 4000, input: 6667 }]);
    await expect(save(ana, ok)).resolves.toBeTruthy();
    const off = bill('percent', [{ user_id: ana, amount_minor: 2000, input: 3000 }, { user_id: ben, amount_minor: 4000, input: 6000 }]);
    await expect(save(ana, off)).rejects.toThrow(/add up to 100%/);
  });

  it('shares are whole numbers from 1 to 1000', async () => {
    await expect(save(ana, bill('shares', [{ user_id: ana, amount_minor: 2000, input: 1 }, { user_id: ben, amount_minor: 4000, input: 2 }]))).resolves.toBeTruthy();
    await expect(save(ana, bill('shares', [{ user_id: ana, amount_minor: 2000, input: 0 }, { user_id: ben, amount_minor: 4000, input: 2 }]))).rejects.toThrow(/between 1 and 1000/);
  });

  it('the amounts must still add up to the total, whatever the mode', async () => {
    const p = JSON.parse(bill('exact', [{ user_id: ana, amount_minor: 1000, input: 1000 }, { user_id: ben, amount_minor: 1000, input: 1000 }]));
    p.total_minor = 2500;
    p.total_base_minor = 2500;
    await expect(save(ana, JSON.stringify(p))).rejects.toThrow(/don't add up/);
  });
});

describe('several payers', () => {
  const three = (amount: number) => [ana, ben, cleo].map((user_id) => ({ user_id, amount_minor: amount }));
  const payers = (list: [string, number][]) => list.map(([user_id, amount]) => ({ user_id, amount_minor: amount, amount_base_minor: amount }));
  let id: string;

  it('who paid what is kept, and the one who paid most stands for the bill', async () => {
    const before = await net();
    id = await save(ben, bill('equal', three(3000), { paid_by: ben, payers: payers([[ana, 3000], [ben, 6000]]) }));
    const rows = (await db.query('select user_id, amount_minor from public.bill_payers where bill_id = $1 order by amount_minor', [id])).rows;
    expect(rows.map((r) => [r.user_id, Number(r.amount_minor)])).toEqual([
      [ana, 3000],
      [ben, 6000],
    ]);
    expect((await db.query('select paid_by from public.bills where id = $1', [id])).rows[0].paid_by).toBe(ben);
    // Ana paid 3000 and had 3000: square on this bill. Ben paid 6000, had 3000: +3000. Cleo: −3000.
    const after = await net();
    const delta = (u: string) => (after[u] ?? 0) - (before[u] ?? 0);
    expect([delta(ana), delta(ben), delta(cleo)]).toEqual([0, 3000, -3000]);
  });

  it('what they paid must add up to the total; everyone who paid must be on the trip', async () => {
    await expect(save(ben, bill('equal', three(3000), { paid_by: ben, payers: payers([[ana, 3000], [ben, 5000]]) }))).rejects.toThrow(/add up to the total/);
    await expect(save(ben, bill('equal', three(3000), { paid_by: ben, payers: payers([[outsider, 3000], [ben, 6000]]) }))).rejects.toThrow(/must be in the trip/);
    await expect(save(ben, bill('equal', three(3000), { paid_by: ben, payers: payers([[ben, 3000], [ben, 6000]]) }))).rejects.toThrow(/appears twice/);
  });

  it('any of the payers can edit it; back to one payer clears the list', async () => {
    await save(ana, bill('equal', three(3000), { id, paid_by: ana }));
    expect((await db.query('select count(*)::int as n from public.bill_payers where bill_id = $1', [id])).rows[0].n).toBe(0);
    expect((await db.query('select paid_by from public.bills where id = $1', [id])).rows[0].paid_by).toBe(ana);
  });

  it('members read who paid; others don’t', async () => {
    const other = await save(ana, bill('equal', three(1000), { payers: payers([[ana, 1000], [cleo, 2000]]) }));
    expect((await as(db, ben, (q) => q('select user_id from public.bill_payers where bill_id = $1', [other]))).rowCount).toBe(2);
    expect((await as(db, outsider, (q) => q('select user_id from public.bill_payers where bill_id = $1', [other]))).rowCount).toBe(0);
    await expect(as(db, ana, (q) => q('insert into public.bill_payers (bill_id, user_id, amount_minor, amount_base_minor) values ($1, $2, 1, 1)', [other, ben]))).rejects.toThrow(/permission denied/);
  });
});
