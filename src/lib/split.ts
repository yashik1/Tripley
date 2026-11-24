/**
 * The split engine. Pure functions, no I/O, all amounts in integer minor units.
 *
 * Itemized mode: each item's price is divided between the people who had it
 * (by weight), then tax / service / tip / discount are divided in proportion
 * to each person's item subtotal. Equal mode: the total is divided evenly.
 *
 * Every division uses the largest-remainder method so that the parts always
 * add up to exactly the whole. Nobody is ever a cent short or over.
 */

export type ItemShare = { userId: string; weight: number };

export type SplitItem = {
  name: string;
  lineTotalMinor: number;
  shares: ItemShare[];
};

export type Extras = {
  taxMinor?: number;
  serviceMinor?: number;
  tipMinor?: number;
  discountMinor?: number;
};

export type ItemizedSplitInput = Extras & {
  mode: 'itemized';
  items: SplitItem[];
};

export type EqualSplitInput = {
  mode: 'equal';
  totalMinor: number;
  participants: string[];
};

/** Each person's exact amount; they must add up to the total. */
export type ExactSplitInput = {
  mode: 'exact';
  totalMinor: number;
  amounts: { userId: string; amountMinor: number }[];
};

/** Each person's percentage, in basis points (100% = 10000); they must add up to 100%. */
export type PercentSplitInput = {
  mode: 'percent';
  totalMinor: number;
  percents: { userId: string; basisPoints: number }[];
};

/** Each person's number of shares (a couple can count as 2). */
export type SharesSplitInput = {
  mode: 'shares';
  totalMinor: number;
  shares: { userId: string; weight: number }[];
};

export type SplitInput = ItemizedSplitInput | EqualSplitInput | ExactSplitInput | PercentSplitInput | SharesSplitInput;

export type PersonShare = {
  userId: string;
  itemsMinor: number;
  extrasMinor: number;
  totalMinor: number;
};

export type SplitIssue =
  | { kind: 'no-items' }
  | { kind: 'no-participants' }
  | { kind: 'unassigned-item'; index: number; name: string }
  | { kind: 'negative-total' }
  | { kind: 'invalid-amount'; index: number; name: string }
  | { kind: 'amounts-mismatch'; leftMinor: number }
  | { kind: 'percent-mismatch'; leftBasisPoints: number };

export type SplitResult = {
  ok: boolean;
  issues: SplitIssue[];
  subtotalMinor: number;
  extrasMinor: number;
  totalMinor: number;
  shares: PersonShare[];
};

/**
 * Divide `total` into parts proportional to `weights`, using the largest-remainder
 * method. The result always sums to `total`. Ties go to the earlier index, so the
 * output is deterministic. Negative totals (e.g. a discount) are supported.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total)) throw new Error('allocate: total must be an integer');
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new Error('allocate: weights must be non-negative integers');
  }
  return allocateBig(total, weights.map((w) => BigInt(w)));
}

/** Same as `allocate`, with BigInt weights (used for exact fractional shares). */
export function allocateBig(total: number, weights: bigint[]): number[] {
  if (weights.length === 0) {
    if (total === 0) return [];
    throw new Error('allocate: no weights to allocate to');
  }
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) {
    if (total === 0) return weights.map(() => 0);
    // No basis for proportion: fall back to equal parts.
    return allocateBig(total, weights.map(() => 1n));
  }
  // Exact integer arithmetic so huge amounts (e.g. IDR, VND) never drift.
  const sign = total < 0 ? -1 : 1;
  const abs = BigInt(Math.abs(total));
  const floors: bigint[] = [];
  const remainders: bigint[] = [];
  for (const w of weights) {
    const scaled = abs * w;
    floors.push(scaled / sum);
    remainders.push(scaled % sum);
  }
  let leftover = Number(abs - floors.reduce((a, b) => a + b, 0n));
  const order = weights
    .map((w, i) => ({ i, rem: remainders[i], w }))
    .filter((e) => e.w > 0n)
    .sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
  const result = floors.map((f) => Number(f));
  for (let k = 0; leftover > 0; k = (k + 1) % order.length) {
    result[order[k].i] += 1;
    leftover -= 1;
  }
  return result.map((x) => (x === 0 ? 0 : x * sign));
}

// Precision used to carry each person's exact (fractional) item share into the
// final allocation, so rounding happens once over the whole bill.
const SHARE_PRECISION = 1_000_000_000n;

function netExtras(e: Extras): number {
  return (e.taxMinor ?? 0) + (e.serviceMinor ?? 0) + (e.tipMinor ?? 0) - (e.discountMinor ?? 0);
}

export function computeSplit(input: SplitInput): SplitResult {
  if (input.mode === 'equal') return computeEqual(input);
  if (input.mode === 'exact') return computeExact(input);
  if (input.mode === 'percent') return computeByWeight(input.totalMinor, input.percents.map((p) => ({ userId: p.userId, weight: p.basisPoints })), 'percent');
  if (input.mode === 'shares') return computeByWeight(input.totalMinor, input.shares, 'shares');
  return computeItemized(input);
}

const fail = (totalMinor: number, issues: SplitIssue[]): SplitResult => ({ ok: false, issues, subtotalMinor: totalMinor, extrasMinor: 0, totalMinor, shares: [] });
const whole = (userId: string, minor: number): PersonShare => ({ userId, itemsMinor: minor, extrasMinor: 0, totalMinor: minor });

function computeExact(input: ExactSplitInput): SplitResult {
  const rows = input.amounts.filter((a) => a.amountMinor !== 0);
  const issues: SplitIssue[] = [];
  if (input.totalMinor < 0) issues.push({ kind: 'negative-total' });
  if (rows.length === 0) issues.push({ kind: 'no-participants' });
  rows.forEach((a, index) => {
    if (!Number.isSafeInteger(a.amountMinor) || a.amountMinor < 0) issues.push({ kind: 'invalid-amount', index, name: '' });
  });
  const sum = rows.reduce((t, a) => t + (Number.isSafeInteger(a.amountMinor) ? a.amountMinor : 0), 0);
  if (issues.length === 0 && sum !== input.totalMinor) issues.push({ kind: 'amounts-mismatch', leftMinor: input.totalMinor - sum });
  if (issues.length > 0) return { ...fail(input.totalMinor, issues), shares: rows.filter((a) => a.amountMinor >= 0).map((a) => whole(a.userId, a.amountMinor)) };
  return { ok: true, issues, subtotalMinor: input.totalMinor, extrasMinor: 0, totalMinor: input.totalMinor, shares: rows.map((a) => whole(a.userId, a.amountMinor)) };
}

/** Percentages (basis points that must total 10000) or shares (any positive whole numbers). */
function computeByWeight(totalMinor: number, list: { userId: string; weight: number }[], kind: 'percent' | 'shares'): SplitResult {
  const rows = list.filter((w) => w.weight !== 0);
  const issues: SplitIssue[] = [];
  if (totalMinor < 0) issues.push({ kind: 'negative-total' });
  if (rows.length === 0) issues.push({ kind: 'no-participants' });
  rows.forEach((w, index) => {
    if (!Number.isSafeInteger(w.weight) || w.weight < 0 || (kind === 'shares' && w.weight > 1000)) issues.push({ kind: 'invalid-amount', index, name: '' });
  });
  if (issues.length === 0 && kind === 'percent') {
    const sum = rows.reduce((t, w) => t + w.weight, 0);
    if (sum !== 10_000) issues.push({ kind: 'percent-mismatch', leftBasisPoints: 10_000 - sum });
  }
  if (issues.length > 0) return fail(totalMinor, issues);
  const parts = allocate(totalMinor, rows.map((w) => w.weight));
  return { ok: true, issues, subtotalMinor: totalMinor, extrasMinor: 0, totalMinor, shares: rows.map((w, i) => whole(w.userId, parts[i])) };
}

/**
 * Who owes which payer on a bill paid by several people: each share is
 * divided between the payers in proportion to what they paid. Whole minor
 * units, and exact both ways: each person's parts add up to their share, and
 * each payer receives exactly what they paid.
 */
export function splitAcrossPayers(
  shares: { userId: string; amountMinor: number }[],
  payers: { userId: string; amountMinor: number }[],
): { userId: string; payerId: string; amountMinor: number }[] {
  const total = payers.reduce((t, p) => t + p.amountMinor, 0);
  if (payers.length <= 1 || total <= 0 || shares.reduce((t, s) => t + s.amountMinor, 0) !== total) {
    const only = payers[0]?.userId ?? '';
    return shares.map((s) => ({ userId: s.userId, payerId: only, amountMinor: s.amountMinor }));
  }
  const used = shares.map(() => 0);
  const out: { userId: string; payerId: string; amountMinor: number }[] = [];
  payers.forEach((payer, j) => {
    const last = j === payers.length - 1;
    // The last payer takes what's left of every share: their column adds up by construction.
    if (last) {
      shares.forEach((s, i) => out.push({ userId: s.userId, payerId: payer.userId, amountMinor: s.amountMinor - used[i] }));
      return;
    }
    const big = BigInt(total);
    const exact = shares.map((s) => BigInt(s.amountMinor) * BigInt(payer.amountMinor));
    const part = exact.map((e, i) => Math.min(Number(e / big), shares[i].amountMinor - used[i]));
    let deficit = payer.amountMinor - part.reduce((a, b) => a + b, 0);
    // Hand out the missing units by largest remainder, to shares that still have room.
    const order = shares
      .map((_, i) => ({ i, rem: exact[i] % big }))
      .sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
    let progress = true;
    while (deficit > 0 && progress) {
      progress = false;
      for (const { i } of order) {
        if (deficit === 0) break;
        const room = shares[i].amountMinor - used[i] - part[i];
        if (room > 0) {
          // A whole remainder unit first; later rounds can give more where there's room.
          part[i] += 1;
          deficit -= 1;
          progress = true;
        }
      }
    }
    shares.forEach((s, i) => {
      used[i] += part[i];
      out.push({ userId: s.userId, payerId: payer.userId, amountMinor: part[i] });
    });
  });
  return out.filter((x) => x.amountMinor !== 0);
}

function computeEqual(input: EqualSplitInput): SplitResult {
  const participants = [...new Set(input.participants)];
  const issues: SplitIssue[] = [];
  if (participants.length === 0) issues.push({ kind: 'no-participants' });
  if (input.totalMinor < 0) issues.push({ kind: 'negative-total' });
  if (issues.length > 0) {
    return { ok: false, issues, subtotalMinor: input.totalMinor, extrasMinor: 0, totalMinor: input.totalMinor, shares: [] };
  }
  const parts = allocate(input.totalMinor, participants.map(() => 1));
  return {
    ok: true,
    issues,
    subtotalMinor: input.totalMinor,
    extrasMinor: 0,
    totalMinor: input.totalMinor,
    shares: participants.map((userId, i) => ({
      userId,
      itemsMinor: parts[i],
      extrasMinor: 0,
      totalMinor: parts[i],
    })),
  };
}

function computeItemized(input: ItemizedSplitInput): SplitResult {
  const issues: SplitIssue[] = [];
  if (input.items.length === 0) issues.push({ kind: 'no-items' });

  const itemsByUser = new Map<string, number>();
  const exactByUser = new Map<string, bigint>();
  const order: string[] = [];
  let subtotal = 0;

  input.items.forEach((item, index) => {
    if (!Number.isInteger(item.lineTotalMinor) || item.lineTotalMinor < 0) {
      issues.push({ kind: 'invalid-amount', index, name: item.name });
      return;
    }
    subtotal += item.lineTotalMinor;
    const shares = item.shares.filter((s) => s.weight > 0);
    if (shares.length === 0) {
      if (item.lineTotalMinor > 0) issues.push({ kind: 'unassigned-item', index, name: item.name });
      return;
    }
    // Merge duplicate users on the same item.
    const merged = new Map<string, number>();
    for (const s of shares) merged.set(s.userId, (merged.get(s.userId) ?? 0) + s.weight);
    const users = [...merged.keys()];
    const weights = users.map((u) => merged.get(u)!);
    const weightSum = BigInt(weights.reduce((a, b) => a + b, 0));
    const parts = allocate(item.lineTotalMinor, weights);
    users.forEach((u, i) => {
      if (!itemsByUser.has(u)) {
        itemsByUser.set(u, 0);
        exactByUser.set(u, 0n);
        order.push(u);
      }
      itemsByUser.set(u, itemsByUser.get(u)! + parts[i]);
      const exact = (BigInt(item.lineTotalMinor) * BigInt(weights[i]) * SHARE_PRECISION) / weightSum;
      exactByUser.set(u, exactByUser.get(u)! + exact);
    });
  });

  const extras = netExtras(input);
  const total = subtotal + extras;
  if (total < 0) issues.push({ kind: 'negative-total' });

  // Each person's total is their exact fraction of the item subtotal applied to
  // the whole bill, rounded once. Items are shown rounded; extras take the rest.
  const userSubtotals = order.map((u) => itemsByUser.get(u)!);
  const totals =
    order.length > 0 && total >= 0 ? allocateBig(total, order.map((u) => exactByUser.get(u)!)) : [];

  const shares: PersonShare[] = order.map((userId, i) => ({
    userId,
    itemsMinor: userSubtotals[i],
    extrasMinor: (totals[i] ?? userSubtotals[i]) - userSubtotals[i],
    totalMinor: totals[i] ?? userSubtotals[i],
  }));

  return {
    ok: issues.length === 0,
    issues,
    subtotalMinor: subtotal,
    extrasMinor: extras,
    totalMinor: total,
    shares,
  };
}

/**
 * Convert each person's share into the trip's base currency so that the
 * converted parts add up exactly to the converted bill total.
 */
export function convertShares(
  shares: { userId: string; totalMinor: number }[],
  totalBaseMinor: number,
): { userId: string; amountBaseMinor: number }[] {
  const parts = allocate(
    totalBaseMinor,
    shares.map((s) => Math.max(0, s.totalMinor)),
  );
  return shares.map((s, i) => ({ userId: s.userId, amountBaseMinor: parts[i] }));
}

/** Human-readable description of a split problem for the bill editor. */
export function describeIssue(issue: SplitIssue): string {
  switch (issue.kind) {
    case 'no-items':
      return 'Add at least one item.';
    case 'no-participants':
      return 'Choose who is splitting this bill.';
    case 'unassigned-item':
      return `"${issue.name || `Item ${issue.index + 1}`}" isn't assigned to anyone yet.`;
    case 'negative-total':
      return 'The discount is bigger than the bill.';
    case 'invalid-amount':
      return issue.name ? `"${issue.name}" has an invalid price.` : 'Check the amounts: whole, positive numbers only.';
    case 'amounts-mismatch':
      return issue.leftMinor > 0 ? 'Some of the total isn’t assigned to anyone yet.' : 'The amounts add up to more than the total.';
    case 'percent-mismatch':
      return issue.leftBasisPoints > 0 ? `${issue.leftBasisPoints / 100}% still to assign.` : `That’s ${-issue.leftBasisPoints / 100}% too much.`;
  }
}
