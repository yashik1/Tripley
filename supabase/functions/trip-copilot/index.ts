// Ask about this trip (the trip copilot).
//
// POST { trip_id: "<uuid>", request_id: "<uuid>", question: "What's left to book?" }
// with the user's Authorization header. Reads the trip as the user (so only
// what they may see, and only the fields listed in _shared/trip-copilot.ts),
// reserves one AI request from the monthly allowance, asks the AI (Tripley's
// own Ollama model by default, see _shared/ai.ts) for a short answer and at
// most five suggested stops as structured JSON, and returns { answer,
// scans_left }. A slow answer replies 202 { status: "working" } and finishes
// in the background; the app checks back with ai_request_status. Nothing is
// written to the trip here: suggestions go into the plan only if someone adds
// them in the app.
//
// Logs never include the question, the answer, the trip's contents or tokens.

import { askAi, backgroundRunner, inlineWaitMs } from '../_shared/ai-provider.ts';
import { quotaDeps } from '../_shared/ai-quota.ts';
import { envNumber } from '../_shared/env.ts';
import { clientIp, ipLimiter } from '../_shared/http.ts';
import { groupText, type GroupSummary } from '../_shared/plan-draft.ts';
import { handleCopilot, pollLeader, type CopilotContext } from '../_shared/trip-copilot.ts';
import { adminClient, userClient } from '../_shared/supabase.ts';

const ipAllowed = ipLimiter(envNumber('AI_SCAN_PER_IP_PER_MINUTE', 20));

async function loadContext(authorization: string, tripId: string, today: string): Promise<CopilotContext | null> {
  const db = userClient(authorization);
  const trip = await db.from('trips').select('name, destination, starts_on, ends_on, base_currency, budget_minor').eq('id', tripId).maybeSingle();
  if (trip.error) throw trip.error;
  if (!trip.data) return null;
  const [members, group, stops, bookings, bills, ideas, polls] = await Promise.all([
    db.from('trip_members').select('user_id', { count: 'exact', head: true }).eq('trip_id', tripId),
    // What the group wants, without names. Optional: an answer without it still works.
    db.rpc('trip_prefs_summary', { p_trip: tripId }),
    db.from('itinerary_items').select('day, title, starts_at, ends_at, kind, cost_minor, cost_currency').eq('trip_id', tripId).gte('day', today).order('day').order('starts_at').limit(150),
    // Shared and checked bookings only: no codes, addresses, notes or files.
    db.from('trip_bookings').select('kind, title, start_day, start_time, end_day, end_time').eq('trip_id', tripId).eq('private', false).eq('needs_review', false).limit(60),
    db.from('bills').select('category, total_base_minor').eq('trip_id', tripId).limit(2000),
    db.from('trip_suggestions').select('name, category, itinerary_item_id, suggestion_votes(user_id)').eq('trip_id', tripId).limit(60),
    db
      .from('trip_polls')
      .select('question, ranked, count_rule, closed_at, closes_at, poll_options!poll_options_poll_id_fkey(id, label), poll_votes(user_id, option_id, rank)')
      .eq('trip_id', tripId)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  for (const r of [members, stops, bookings, bills, ideas, polls]) if (r.error) throw r.error;

  const t = trip.data as { name: string; destination: string | null; starts_on: string | null; ends_on: string | null; base_currency: string; budget_minor: number | null };
  const byCategory = new Map<string, number>();
  let total = 0;
  for (const b of (bills.data ?? []) as { category: string | null; total_base_minor: number }[]) {
    const minor = Number(b.total_base_minor) || 0;
    total += minor;
    byCategory.set(b.category ?? 'other', (byCategory.get(b.category ?? 'other') ?? 0) + minor);
  }
  type Idea = { name: string; category: string; itinerary_item_id: string | null; suggestion_votes: unknown[] };
  type PollRow = Parameters<typeof pollLeader>[0] & { question: string; closed_at: string | null; closes_at: string | null };
  const now = Date.now();
  return {
    trip: { name: t.name, destination: t.destination, starts_on: t.starts_on, ends_on: t.ends_on, currency: t.base_currency, budget_minor: t.budget_minor == null ? null : Number(t.budget_minor) },
    people: members.count ?? 1,
    group: group.error ? null : groupText(group.data as GroupSummary, t.base_currency),
    stops: ((stops.data ?? []) as CopilotContext['stops']).map((s) => ({ ...s, cost_minor: s.cost_minor == null ? null : Number(s.cost_minor) })),
    bookings: (bookings.data ?? []) as CopilotContext['bookings'],
    spent: { total_minor: total, by_category: [...byCategory].map(([category, minor]) => ({ category, minor })).sort((a, b) => b.minor - a.minor) },
    ideas: ((ideas.data ?? []) as Idea[])
      .map((i) => ({ name: i.name, category: i.category, votes: i.suggestion_votes?.length ?? 0, planned: !!i.itinerary_item_id }))
      .sort((a, b) => b.votes - a.votes),
    polls: ((polls.data ?? []) as PollRow[]).map((p) => ({
      question: p.question,
      open: !p.closed_at && !(p.closes_at && Date.parse(p.closes_at) <= now),
      leading: pollLeader(p),
    })),
  };
}

Deno.serve((req) => {
  const admin = adminClient();
  return handleCopilot(
    req,
    {
      ...quotaDeps(admin),
      monthlyLimit: envNumber('AI_SCAN_MONTHLY_LIMIT', 60),
      perMinute: envNumber('AI_SCAN_PER_USER_PER_MINUTE', 6),
      loadContext,
      ask: (prompt, schema) => askAi({ kind: 'ask', prompt, schema, maxTokens: 1500, effort: 'low' }),
      today: () => new Date().toISOString().slice(0, 10),
      now: () => new Date(),
      background: backgroundRunner(),
      inlineWaitMs: inlineWaitMs(),
      ipAllowed,
      log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
    },
    clientIp(req),
  );
});
