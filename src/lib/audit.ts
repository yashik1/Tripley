/**
 * Plain words for each line of a trip's edit history (trip_audit). Pure, so
 * it can be unit tested.
 */
import { CATEGORY_INFO, isBillCategory } from './budget';
import { formatMoney } from './currency';
import type { AuditEntry } from './types';

export type AuditText = { title: string; detail?: string };

const SPLIT: Record<string, string> = {
  equal: 'equally',
  itemized: 'by item',
  exact: 'by exact amounts',
  percent: 'by percentage',
  shares: 'by shares',
};
const ROLE: Record<string, string> = { organizer: 'the organizer', co_organizer: 'a co-organizer', member: 'a member' };

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0));
const pair = (v: unknown): [unknown, unknown] | null => (Array.isArray(v) && v.length === 2 ? [v[0], v[1]] : null);
const category = (v: unknown) => (isBillCategory(v) ? CATEGORY_INFO[v].label : str(v) || 'none');

/**
 * @param nameOf a person's name ("You" for the reader, "Former member" for someone who left)
 * @param me the reader, so they read as "you" in the middle of a sentence
 * @param base the trip's currency (payments are in it)
 */
export function describeAudit(e: AuditEntry, nameOf: (id: string) => string, me: string, base: string): AuditText {
  const s = e.summary ?? {};
  const actor = e.actor ? nameOf(e.actor) : 'Someone';
  const whom = (id: unknown) => (str(id) === me ? 'you' : nameOf(str(id)));
  const whose = (id: unknown) => (str(id) === me ? 'your' : `${nameOf(str(id))}’s`);

  if (e.entity === 'bill') {
    const title = `“${str(s.title)}”`;
    const currency = str(s.currency) || base;
    const amount = formatMoney(num(s.total_minor), currency);
    if (e.action === 'added') return { title: `${actor} added ${title}`, detail: amount };
    if (e.action === 'deleted') return { title: `${actor} deleted ${title}`, detail: amount };
    const c = (s.changes ?? {}) as Record<string, unknown>;
    const lines: string[] = [];
    const t = pair(c.title);
    if (t) lines.push(`Name: “${str(t[0])}” → “${str(t[1])}”`);
    const money = pair(c.total_minor);
    const cur = pair(c.currency);
    if (money || cur) {
      const [fromCur, toCur] = cur ? [str(cur[0]), str(cur[1])] : [currency, currency];
      const [from, to] = money ? [num(money[0]), num(money[1])] : [num(s.total_minor), num(s.total_minor)];
      lines.push(`Amount: ${formatMoney(from, fromCur)} → ${formatMoney(to, toCur)}`);
    }
    const payer = pair(c.paid_by);
    if (payer) lines.push(`Paid by: ${nameOf(str(payer[0]))} → ${nameOf(str(payer[1]))}`);
    const split = pair(c.split_mode);
    if (split) lines.push(`Split: ${SPLIT[str(split[0])] ?? str(split[0])} → ${SPLIT[str(split[1])] ?? str(split[1])}`);
    const cat = pair(c.category);
    if (cat) lines.push(`Category: ${category(cat[0])} → ${category(cat[1])}`);
    const date = pair(c.bill_date);
    if (date) lines.push(`Date: ${str(date[0])} → ${str(date[1])}`);
    return { title: `${actor} edited ${title}`, detail: lines.length ? lines.join('\n') : 'Changed who’s in the split, who paid what, or the notes' };
  }

  if (e.entity === 'settlement') {
    const amount = formatMoney(num(s.amount_base_minor), base);
    const from = s.from;
    const to = s.to;
    switch (e.action) {
      case 'paid':
        return {
          title: `${nameOf(str(from))} paid ${whom(to)} ${amount}`,
          detail: e.actor && e.actor !== str(from) ? `Recorded by ${whom(e.actor)}` : undefined,
        };
      case 'confirmed':
        return { title: `${actor} confirmed ${whose(from)} payment of ${amount}` };
      case 'disputed':
        return { title: `${actor} said ${whose(from)} payment of ${amount} didn’t arrive` };
      default:
        return { title: `${actor} removed a payment: ${nameOf(str(from))} → ${whom(to)}, ${amount}` };
    }
  }

  // Members
  const user = s.user ?? e.entity_id;
  if (e.action === 'joined') return { title: `${nameOf(str(user))} joined the trip` };
  if (e.action === 'left') return { title: e.actor && e.actor !== str(user) ? `${actor} removed ${whom(user)}` : `${nameOf(str(user))} left the trip` };
  return { title: `${actor} made ${whom(user)} ${ROLE[str(s.to)] ?? str(s.to)}` };
}
