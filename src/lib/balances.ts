/**
 * Who owes whom, netted per pair of people, in the trip's base currency.
 *
 * For each pair (A, B):
 *   net = A's shares on bills B paid - B's shares on bills A paid
 *         - settlements A->B + settlements B->A        (disputed ones don't count)
 * A positive net means A owes B.
 */

import { splitAcrossPayers } from './split';

export type ShareRow = {
  billId: string;
  billTitle?: string;
  paidBy: string;
  userId: string;
  amountBaseMinor: number;
};

export type SettlementStatus = 'paid' | 'confirmed' | 'disputed';

export type SettlementRow = {
  id: string;
  fromUser: string;
  toUser: string;
  amountBaseMinor: number;
  status: SettlementStatus;
};

export type BreakdownLine = {
  kind: 'bill' | 'settlement';
  id: string;
  title?: string;
  /** Positive: increases what `from` owes `to`. Negative: reduces it. */
  amountMinor: number;
};

export type PairBalance = {
  /** The person who owes. */
  from: string;
  /** The person who is owed. */
  to: string;
  amountMinor: number;
  breakdown: BreakdownLine[];
};

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Net balances for every pair of people with a non-zero balance. */
export function computePairBalances(
  shares: ShareRow[],
  settlements: SettlementRow[],
): PairBalance[] {
  // Signed amount per unordered pair: positive means the lexicographically
  // smaller id ("lo") owes the larger id ("hi").
  const net = new Map<string, { lo: string; hi: string; amount: number; lines: BreakdownLine[] }>();

  const add = (debtor: string, creditor: string, amount: number, line: Omit<BreakdownLine, 'amountMinor'>) => {
    if (debtor === creditor || amount === 0) return;
    const k = key(debtor, creditor);
    const lo = debtor < creditor ? debtor : creditor;
    const hi = debtor < creditor ? creditor : debtor;
    const entry = net.get(k) ?? { lo, hi, amount: 0, lines: [] };
    const signed = debtor === lo ? amount : -amount;
    entry.amount += signed;
    entry.lines.push({ ...line, amountMinor: signed });
    net.set(k, entry);
  };

  for (const s of shares) {
    add(s.userId, s.paidBy, s.amountBaseMinor, { kind: 'bill', id: s.billId, title: s.billTitle });
  }
  for (const st of settlements) {
    if (st.status === 'disputed') continue;
    // Paying someone reduces what you owe them.
    add(st.fromUser, st.toUser, -st.amountBaseMinor, { kind: 'settlement', id: st.id });
  }

  const result: PairBalance[] = [];
  for (const entry of net.values()) {
    if (entry.amount === 0) continue;
    const loOwes = entry.amount > 0;
    result.push({
      from: loOwes ? entry.lo : entry.hi,
      to: loOwes ? entry.hi : entry.lo,
      amountMinor: Math.abs(entry.amount),
      // Re-express each line from the debtor's point of view.
      breakdown: entry.lines.map((l) => ({ ...l, amountMinor: loOwes ? l.amountMinor : -l.amountMinor })),
    });
  }
  return result.sort((a, b) => b.amountMinor - a.amountMinor);
}

export type UserSummary = {
  /** People this user owes. */
  owes: PairBalance[];
  /** People who owe this user. */
  owed: PairBalance[];
  /** Positive: others owe this user overall. Negative: this user owes overall. */
  netMinor: number;
};

export function summarizeForUser(pairs: PairBalance[], userId: string): UserSummary {
  const owes = pairs.filter((p) => p.from === userId);
  const owed = pairs.filter((p) => p.to === userId);
  const netMinor =
    owed.reduce((a, p) => a + p.amountMinor, 0) - owes.reduce((a, p) => a + p.amountMinor, 0);
  return { owes, owed, netMinor };
}

/** Net position of every member (positive = is owed money). Sums to zero. */
export function netPerMember(shares: ShareRow[], settlements: SettlementRow[]): Map<string, number> {
  const out = new Map<string, number>();
  const bump = (u: string, v: number) => out.set(u, (out.get(u) ?? 0) + v);
  for (const s of shares) {
    if (s.userId === s.paidBy) continue;
    bump(s.paidBy, s.amountBaseMinor);
    bump(s.userId, -s.amountBaseMinor);
  }
  for (const st of settlements) {
    if (st.status === 'disputed') continue;
    bump(st.fromUser, st.amountBaseMinor);
    bump(st.toUser, -st.amountBaseMinor);
  }
  return out;
}

/** Total each person spent on the trip (their own shares), for the trip summary. */
export function spendPerMember(shares: ShareRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of shares) out.set(s.userId, (out.get(s.userId) ?? 0) + s.amountBaseMinor);
  return out;
}

/** What each person paid for the group (bills they paid), for the spending chart. */
export function paidPerMember(shares: ShareRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of shares) out.set(s.paidBy, (out.get(s.paidBy) ?? 0) + s.amountBaseMinor);
  return out;
}

export type Transfer = { from: string; to: string; amountMinor: number };

/**
 * The fewest payments that settle everyone (at most one fewer than the people
 * involved), from each person's net position (positive = is owed). Greedy:
 * the person who owes most pays the person owed most, as much as both allow,
 * until nobody is left. Whole minor units only; ties go by id so the plan is
 * the same on every phone.
 */
export function simplifyDebts(net: Map<string, number>): Transfer[] {
  const creditors = [...net].filter(([, v]) => v > 0).map(([id, v]) => ({ id, left: v }));
  const debtors = [...net].filter(([, v]) => v < 0).map(([id, v]) => ({ id, left: -v }));
  const order = (a: { id: string; left: number }, b: { id: string; left: number }) => b.left - a.left || (a.id < b.id ? -1 : 1);
  const out: Transfer[] = [];
  creditors.sort(order);
  debtors.sort(order);
  while (creditors.length && debtors.length) {
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.left, d.left);
    out.push({ from: d.id, to: c.id, amountMinor: amount });
    c.left -= amount;
    d.left -= amount;
    if (c.left === 0) creditors.shift();
    if (d.left === 0) debtors.shift();
    creditors.sort(order);
    debtors.sort(order);
  }
  return out;
}

/**
 * Bills paid by several people: each share row becomes one row per payer,
 * divided in proportion to what each paid (exact in whole units; see
 * splitAcrossPayers). Bills with one payer are unchanged.
 */
export function expandForPayers(rows: ShareRow[], payers: { bill_id: string; user_id: string; amount_base_minor: number }[]): ShareRow[] {
  if (payers.length === 0) return rows;
  const byBill = new Map<string, { userId: string; amountMinor: number }[]>();
  for (const p of payers) {
    const list = byBill.get(p.bill_id) ?? [];
    list.push({ userId: p.user_id, amountMinor: p.amount_base_minor });
    byBill.set(p.bill_id, list);
  }
  const out: ShareRow[] = [];
  const grouped = new Map<string, ShareRow[]>();
  for (const r of rows) {
    if (!byBill.has(r.billId)) {
      out.push(r);
      continue;
    }
    const list = grouped.get(r.billId) ?? [];
    list.push(r);
    grouped.set(r.billId, list);
  }
  for (const [billId, list] of grouped) {
    const billPayers = [...byBill.get(billId)!].sort((a, b) => (a.userId < b.userId ? -1 : 1));
    const parts = splitAcrossPayers(
      list.map((r) => ({ userId: r.userId, amountMinor: r.amountBaseMinor })),
      billPayers,
    );
    for (const p of parts) {
      out.push({ billId, billTitle: list[0].billTitle, paidBy: p.payerId, userId: p.userId, amountBaseMinor: p.amountMinor });
    }
  }
  return out;
}
