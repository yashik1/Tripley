/**
 * The trip's money as a spreadsheet (CSV): every bill with each person's
 * share, the payments between people, and where everyone stands.
 *
 * Pure: no device or network access, so it can be unit tested. Saving the file
 * is in save-file.ts (web: a download; phones: the share sheet).
 */
import { minorUnitExponent } from './currency';
import type { Transfer } from './balances';
import type { Bill, Settlement } from './types';

type Cell = string | number | null | undefined;

/** A plain number, which spreadsheets read as one (and can't be a formula). */
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (starting with
 * = + - @, a tab or a carriage return) gets a leading apostrophe, so a bill
 * called "=HYPERLINK(…)" stays text. Quotes, commas and line breaks are quoted.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && !NUMBER.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(cells: Cell[]): string {
  return cells.map(csvCell).join(',');
}

/** Minor units as a decimal number in that currency ("1234.50", "-0.05", "1200" for JPY). */
export function decimal(minor: number, currency: string): string {
  const digits = minorUnitExponent(currency);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  if (digits === 0) return `${sign}${abs}`;
  const unit = 10 ** digits;
  return `${sign}${Math.floor(abs / unit)}.${String(abs % unit).padStart(digits, '0')}`;
}

export type TripExport = {
  tripName: string;
  /** The trip's currency: balances and payments are in it. */
  base: string;
  exportedAt: Date;
  /** Everyone on the trip, in the order their columns should appear. */
  people: { id: string; name: string }[];
  /** A name for anyone who has left (shares and payments still point at them). */
  nameOf: (id: string) => string;
  bills: Bill[];
  settlements: Settlement[];
  /** What each person paid for the group, their shares, and the net (from balances.ts). */
  paid: Map<string, number>;
  spent: Map<string, number>;
  net: Map<string, number>;
  /** The fewest payments that settle everyone. */
  plan: Transfer[];
};

const STATUS: Record<Settlement['status'], string> = { paid: 'Waiting for confirmation', confirmed: 'Confirmed', disputed: 'Not received' };
const KIND: Record<NonNullable<Settlement['kitty_role']>, string> = {
  contribution: 'Cash into the kitty',
  handover: 'Kitty handed over',
  payout: 'Cash back from the kitty',
};

/** The whole file: a title line, then Bills, Payments and Balances, each with its own header row. */
export function tripCsv(x: TripExport): string {
  const { base } = x;
  // Columns for everyone on the trip, then anyone who has left but still has a share.
  const ids = x.people.map((p) => p.id);
  for (const b of x.bills) for (const s of b.bill_shares) if (!ids.includes(s.user_id)) ids.push(s.user_id);
  const name = (id: string) => x.people.find((p) => p.id === id)?.name ?? x.nameOf(id);

  const bills = [...x.bills].sort((a, b) => a.bill_date.localeCompare(b.bill_date) || a.created_at.localeCompare(b.created_at));
  const lines: string[] = [
    csvRow([`${x.tripName}: money`, `All amounts in ${base} unless a column says otherwise`, `Exported ${x.exportedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`]),
    '',
    csvRow(['Bills']),
    csvRow(['Date', 'Title', 'Category', 'Paid by', 'Split', 'Currency', 'Amount', `Amount (${base})`, ...ids.map((id) => `${name(id)} (${base})`)]),
  ];
  for (const b of bills) {
    const payers =
      b.bill_payers && b.bill_payers.length > 1
        ? [...b.bill_payers].sort((p, q) => q.amount_minor - p.amount_minor).map((p) => `${name(p.user_id)} ${decimal(p.amount_minor, b.currency)}`).join('; ')
        : b.kitty_id
          ? `Kitty (${name(b.paid_by)})`
          : name(b.paid_by);
    const share = new Map(b.bill_shares.map((s) => [s.user_id, s.amount_base_minor]));
    lines.push(
      csvRow([
        b.bill_date,
        b.title,
        b.category ?? 'other',
        payers,
        b.split_mode,
        b.currency,
        decimal(b.total_minor, b.currency),
        decimal(b.total_base_minor, base),
        ...ids.map((id) => (share.has(id) ? decimal(share.get(id)!, base) : '')),
      ]),
    );
  }
  const totalBase = bills.reduce((a, b) => a + b.total_base_minor, 0);
  lines.push(csvRow(['', 'Total', '', '', '', '', '', decimal(totalBase, base)]));

  lines.push('', csvRow(['Payments']), csvRow(['Date', 'From', 'To', `Amount (${base})`, 'Status', 'Kind', 'Method', 'Note']));
  for (const s of [...x.settlements].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    lines.push(
      csvRow([
        s.created_at.slice(0, 10),
        name(s.from_user),
        name(s.to_user),
        decimal(s.amount_base_minor, base),
        STATUS[s.status],
        s.kitty_role ? KIND[s.kitty_role] : 'Payment',
        s.method,
        s.note,
      ]),
    );
  }

  lines.push('', csvRow(['Balances']), csvRow(['Person', `Paid for the group (${base})`, `Their shares (${base})`, `Net (${base}): owed to them if positive`]));
  const everyone = [...ids];
  for (const id of x.net.keys()) if (!everyone.includes(id)) everyone.push(id);
  for (const id of everyone) {
    lines.push(csvRow([name(id), decimal(x.paid.get(id) ?? 0, base), decimal(x.spent.get(id) ?? 0, base), decimal(x.net.get(id) ?? 0, base)]));
  }
  if (x.plan.length) {
    lines.push('', csvRow(['To settle up']), csvRow(['From', 'To', `Amount (${base})`]));
    for (const t of x.plan) lines.push(csvRow([name(t.from), name(t.to), decimal(t.amountMinor, base)]));
  }
  // A byte-order mark so Excel reads names with accents correctly; CRLF line ends (RFC 4180).
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** A safe file name: "Algarve villa 2026-11-24.csv". */
export function exportFileName(tripName: string, at: Date): string {
  const clean = tripName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Trip';
  return `${clean} ${at.toISOString().slice(0, 10)}.csv`;
}
