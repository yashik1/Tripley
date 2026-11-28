// A trip's public link (supabase/functions/_shared/shared-trip.ts), for the
// web server's /s/<code> page. Callable signed out: the code is the key.

import { PHOTO_LINK_SECONDS, publicLink, sharedTrip } from '../_shared/shared-trip.ts';
import { BodyError, clientIp, corsHeaders, errorResponse, ipLimiter, json, readJsonObject } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';

// The web server keeps each page for 10 minutes, so this mostly blunts direct floods.
const perIp = ipLimiter(120);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req, 1_000);
  } catch (e) {
    return errorResponse(e instanceof BodyError ? e.status : 400, 'BAD_REQUEST', 'Send a JSON body.');
  }
  const admin = adminClient();
  const publicBase = Deno.env.get('SUPABASE_PUBLIC_URL') || null;
  const answer = await sharedTrip(body, clientIp(req), {
    lookup: async (code) => {
      const { data, error } = await admin.rpc('shared_trip', { p_code: code });
      if (error) throw error;
      return (data as Record<string, unknown> | null) ?? null;
    },
    signPhotos: async (paths) => {
      const { data, error } = await admin.storage.from('trip-photos').createSignedUrls(paths, PHOTO_LINK_SECONDS);
      if (error || !data) return paths.map(() => null);
      return paths.map((p) => {
        const hit = data.find((d) => d.path === p);
        return hit?.signedUrl ? publicLink(hit.signedUrl, publicBase) : null;
      });
    },
    allow: perIp,
  });
  console.log(JSON.stringify({ event: 'shared_trip', status: answer.status }));
  return json(answer.body, answer.status);
});
