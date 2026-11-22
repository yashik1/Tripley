// AI booking reading.
//
// POST { path: "<trip_id>/<file>.pdf|jpg|png|webp", trip_id: "<uuid>",
//        request_id: "<uuid>", context?: "Lisbon, 2–6 Dec 2026" }
// with the user's Authorization header. The file is a trip document the user
// uploaded (trip-docs bucket). Reserves one AI request from the same monthly
// allowance as receipt scans, downloads the file as the user (storage rules
// check trip membership and document privacy), checks it really is a PDF or
// image, asks the AI (Tripley's own Ollama model by default; it reads a PDF's
// text, so a scanned PDF needs a screenshot instead) to read it into
// structured JSON, and returns { booking, scans_left }. A slow read answers
// 202 { status: "working" } and finishes in the background; the app checks
// back with ai_request_status. If anything fails the request is given back; a
// retry with the same request_id returns the same result without charging again.
//
// Logs never include the file, the booking's contents, or tokens.

import { askAi, backgroundRunner, inlineWaitMs } from '../_shared/ai-provider.ts';
import { quotaDeps } from '../_shared/ai-quota.ts';
import { BOOKING_PROMPT, BookingSchema, bookingJsonSchema } from '../_shared/booking.ts';
import { envNumber } from '../_shared/env.ts';
import { clientIp, ipLimiter } from '../_shared/http.ts';
import { pdfText } from '../_shared/pdf-text.ts';
import { BOOKING_SPEC, handleAiRead, type AiReadResult, type FileType } from '../_shared/scan.ts';
import { adminClient, userClient } from '../_shared/supabase.ts';

const ipAllowed = ipLimiter(envNumber('AI_SCAN_PER_IP_PER_MINUTE', 20));

async function readBooking(file: { data: Uint8Array; mediaType: FileType }, context: string | null): Promise<AiReadResult> {
  const res = await askAi(
    {
      kind: 'booking',
      prompt: `${BOOKING_PROMPT}\n\nTrip details: ${context ?? 'unknown'}.`,
      ...(file.mediaType === 'application/pdf' ? { pdf: file.data } : { images: [{ data: file.data, mediaType: file.mediaType }] }),
      schema: bookingJsonSchema as unknown as Record<string, unknown>,
      maxTokens: 1500,
      effort: 'low',
    },
    { pdfText },
  );
  if (!res.ok) return res;
  const parsed = BookingSchema.safeParse(res.data);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: 'unreadable' };
}

Deno.serve((req) => {
  const admin = adminClient();
  return handleAiRead(
    req,
    {
      ...quotaDeps(admin),
      monthlyLimit: envNumber('AI_SCAN_MONTHLY_LIMIT', 60),
      perMinute: envNumber('AI_SCAN_PER_USER_PER_MINUTE', 6),
      maxBytes: 10 * 1024 * 1024,
      download: async (authorization, path) => {
        const { data, error } = await userClient(authorization).storage.from('trip-docs').download(path);
        if (error || !data) return null;
        return new Uint8Array(await data.arrayBuffer());
      },
      read: readBooking,
      background: backgroundRunner(),
      inlineWaitMs: inlineWaitMs(),
      ipAllowed,
      newRequestId: () => crypto.randomUUID(),
      log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
    },
    clientIp(req),
    BOOKING_SPEC,
  );
});
