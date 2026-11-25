// Live status for a flight booking (supabase/functions/_shared/flight.ts).
// Off until FLIGHT_STATUS_API_KEY (an API.Market key subscribed to AeroDataBox) is set.

import { flightStatus } from '../_shared/flight.ts';
import { corsHeaders, errorResponse, ipLimiter, json, readJsonObject } from '../_shared/http.ts';
import { adminClient, userClient } from '../_shared/supabase.ts';

const perUser = ipLimiter(10);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req, 2_000);
  } catch {
    return errorResponse(400, 'BAD_REQUEST', 'Send a JSON body.');
  }
  const admin = adminClient();
  const answer = await flightStatus(req.headers.get('Authorization'), body, {
    apiKey: Deno.env.get('FLIGHT_STATUS_API_KEY') || null,
    now: () => new Date(),
    userId: async (authorization) => {
      const { data } = await userClient(authorization).auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
      return data.user?.id ?? null;
    },
    loadBooking: async (authorization, id) => {
      const { data } = await userClient(authorization).from('trip_bookings').select('kind, title, reference, start_day').eq('id', id).maybeSingle();
      return data;
    },
    readCache: async (flight, day) => {
      const { data } = await admin.from('flight_status_cache').select('data, fetched_at').eq('flight', flight).eq('day', day).maybeSingle();
      return data;
    },
    writeCache: async (flight, day, data) => {
      await admin.from('flight_status_cache').upsert({ flight, day, data, fetched_at: data.fetched_at }, { onConflict: 'flight,day' });
    },
    fetchJson: async (url, headers) => {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
      // A rejected key (401/403) or a used-up quota (429) shows in the logs; never the key or the URL.
      if (![200, 204, 404].includes(res.status)) console.log(JSON.stringify({ event: 'flight_status_provider', status: res.status }));
      return { status: res.status, json: res.status === 200 ? await res.json().catch(() => null) : null };
    },
    allow: perUser,
  });
  console.log(JSON.stringify({ event: 'flight_status', status: answer.status }));
  return json(answer.body, answer.status);
});
