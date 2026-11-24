// AI first-draft plan.
//
// POST { trip_id: "<uuid>", request_id: "<uuid>", pace?: "relaxed" | "balanced" | "packed",
//        notes?: "museums and food, one beach day" }
// with the user's Authorization header. Reads the trip as the user (so only
// what they may see): dates, bucket-list ideas and votes, decided polls, the
// plan and shared bookings. Reserves one AI request from the monthly allowance,
// asks the AI (Tripley's own Ollama model by default, see _shared/ai.ts) for a
// day-by-day draft as structured JSON, keeps only what the app can add
// (shared/plan-draft.ts cleanDraft) and returns { draft, scans_left }. A slow
// draft answers 202 { status: "working" } and finishes in the background; the
// app checks back with ai_request_status. Nothing is added to the plan here:
// the group reviews the draft first.
//
// Logs never include the trip's contents or tokens.

import { aiConfig } from '../_shared/ai.ts';
import { askAi, backgroundRunner, inlineWaitMs } from '../_shared/ai-provider.ts';
import { quotaDeps } from '../_shared/ai-quota.ts';
import { envNumber } from '../_shared/env.ts';
import { clientIp, ipLimiter } from '../_shared/http.ts';
import { groupText, handlePlanDraft, type GroupSummary, type PlanContext } from '../_shared/plan-draft.ts';
import type { AiReadResult } from '../_shared/scan.ts';
import { adminClient, userClient } from '../_shared/supabase.ts';

const ipAllowed = ipLimiter(envNumber('AI_SCAN_PER_IP_PER_MINUTE', 20));
// A small model on a CPU writes slowly, so it drafts fewer days at a time.
const smallModel = aiConfig((name) => Deno.env.get(name)).provider === 'ollama';
const MAX_DAYS = envNumber('PLAN_DRAFT_MAX_DAYS', smallModel ? 5 : 14);

function draft(prompt: string, schema: Record<string, unknown>): Promise<AiReadResult> {
  return askAi({
    kind: 'plan',
    prompt,
    schema,
    maxTokens: 4000,
    effort: (Deno.env.get('PLAN_DRAFT_EFFORT') ?? 'medium') as 'low' | 'medium' | 'high',
  });
}

async function loadContext(authorization: string, tripId: string): Promise<PlanContext | null> {
  const db = userClient(authorization);
  const trip = await db.from('trips').select('name, destination, starts_on, ends_on, base_currency').eq('id', tripId).maybeSingle();
  if (trip.error) throw trip.error;
  if (!trip.data) return null;
  const today = new Date().toISOString().slice(0, 10);
  const [ideas, polls, stops, bookings, group] = await Promise.all([
    db.from('trip_suggestions').select('id, name, category, address, itinerary_item_id, suggestion_votes(user_id)').eq('trip_id', tripId).limit(60),
    db
      .from('trip_polls')
      .select('question, closed_at, closes_at, poll_options!poll_options_poll_id_fkey(id, label), poll_votes(option_id)')
      .eq('trip_id', tripId)
      .limit(30),
    db.from('itinerary_items').select('day, title, starts_at, ends_at').eq('trip_id', tripId).gte('day', today).limit(150),
    db.from('trip_bookings').select('kind, title, start_day, start_time, end_day, end_time').eq('trip_id', tripId).limit(60),
    // What the group wants, without names. Optional: a draft without it still works.
    db.rpc('trip_prefs_summary', { p_trip: tripId }),
  ]);
  for (const r of [ideas, polls, stops, bookings]) if (r.error) throw r.error;
  type Idea = { id: string; name: string; category: string; address: string | null; itinerary_item_id: string | null; suggestion_votes: unknown[] };
  type PollRow = { question: string; closed_at: string | null; closes_at: string | null; poll_options: { id: string; label: string }[]; poll_votes: { option_id: string }[] };
  const now = Date.now();
  const { base_currency: currency, ...tripInfo } = trip.data as PlanContext['trip'] & { base_currency: string };
  return {
    trip: tripInfo,
    group: group.error ? null : groupText(group.data as GroupSummary, currency),
    ideas: ((ideas.data ?? []) as Idea[])
      .map((i) => ({ id: i.id, name: i.name, category: i.category, address: i.address, votes: i.suggestion_votes?.length ?? 0, planned: !!i.itinerary_item_id }))
      .sort((a, b) => b.votes - a.votes),
    decided: ((polls.data ?? []) as PollRow[])
      .filter((p) => p.closed_at || (p.closes_at && Date.parse(p.closes_at) <= now))
      .map((p) => {
        const count = (id: string) => p.poll_votes.filter((v) => v.option_id === id).length;
        const best = [...p.poll_options].sort((a, b) => count(b.id) - count(a.id))[0];
        return best && count(best.id) > 0 ? { question: p.question, winner: best.label } : null;
      })
      .filter((x): x is { question: string; winner: string } => !!x),
    stops: (stops.data ?? []) as PlanContext['stops'],
    bookings: (bookings.data ?? []) as PlanContext['bookings'],
  };
}

Deno.serve((req) => {
  const admin = adminClient();
  return handlePlanDraft(
    req,
    {
      ...quotaDeps(admin),
      monthlyLimit: envNumber('AI_SCAN_MONTHLY_LIMIT', 60),
      perMinute: envNumber('AI_SCAN_PER_USER_PER_MINUTE', 6),
      loadContext,
      draft,
      today: () => new Date().toISOString().slice(0, 10),
      maxDays: MAX_DAYS,
      background: backgroundRunner(),
      inlineWaitMs: inlineWaitMs(),
      ipAllowed,
      log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
    },
    clientIp(req),
  );
});
