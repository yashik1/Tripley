// A trip's public link (supabase/functions/_shared/shared-trip.ts), for the
// web server's /s/<code> page: the trip ({ code }), or one of its chosen
// photos ({ code, photo: n }), each checked against the link on every request.
// Callable signed out: the code is the key.

import { sharedPhoto, sharedTrip, type SharedTripDeps } from '../_shared/shared-trip.ts';
import { BodyError, clientIp, errorResponse, ipLimiter, json, readJsonObject } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';

// Only blunts floods at the function itself; the web server limits each visitor
// (in the database) before it asks here, and all its requests share one address.
const perIp = ipLimiter(1200);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req, 1_000);
  } catch (e) {
    return errorResponse(e instanceof BodyError ? e.status : 400, 'BAD_REQUEST', 'Send a JSON body.');
  }
  const admin = adminClient();
  const deps: SharedTripDeps = {
    lookup: async (code) => {
      const { data, error } = await admin.rpc('shared_trip', { p_code: code });
      if (error) throw error;
      return (data as Record<string, unknown> | null) ?? null;
    },
    download: async (path) => {
      const { data, error } = await admin.storage.from('trip-photos').download(path);
      if (error || !data) return null;
      return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type };
    },
    allow: perIp,
  };
  const ip = clientIp(req);

  if (body.photo !== undefined) {
    const answer = await sharedPhoto(body, ip, deps);
    console.log(JSON.stringify({ event: 'shared_photo', status: answer.status }));
    if (answer.status !== 200) return json(answer.body, answer.status);
    return new Response(answer.photo.bytes, {
      status: 200,
      headers: { 'Content-Type': answer.photo.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const answer = await sharedTrip(body, ip, deps);
  console.log(JSON.stringify({ event: 'shared_trip', status: answer.status }));
  return json(answer.body, answer.status);
});
