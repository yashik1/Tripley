// AI receipt reading.
//
// POST { path: "<trip_id>/<file>.jpg", trip_id: "<uuid>", request_id: "<uuid>",
//        currency_hint?: "INR" }
// with the user's Authorization header. Reserves one AI request from the
// monthly allowance (atomically, in the database), downloads the photo as the
// user (so storage rules check trip membership), checks it really is an image,
// asks the AI (Tripley's own Ollama model by default, see _shared/ai.ts) to read
// it into structured JSON, and returns { receipt, scans_left }. A slow read
// answers 202 { status: "working" } and finishes in the background; the app
// checks back with ai_request_status. If anything fails the request is given
// back. Retrying with the same request_id returns the same result without
// charging again.
//
// Logs never include the photo, the receipt's contents, or tokens.

import { askAi, backgroundRunner, inlineWaitMs } from '../_shared/ai-provider.ts';
import { quotaDeps } from '../_shared/ai-quota.ts';
import { envNumber } from '../_shared/env.ts';
import { clientIp, ipLimiter } from '../_shared/http.ts';
import { RECEIPT_PROMPT, ReceiptSchema, receiptJsonSchema } from '../_shared/receipt.ts';
import { handleScan, type ImageType, type ReadResult } from '../_shared/scan.ts';
import { adminClient, userClient } from '../_shared/supabase.ts';

const ipAllowed = ipLimiter(envNumber('AI_SCAN_PER_IP_PER_MINUTE', 20));

async function readReceipt(image: { data: Uint8Array; mediaType: ImageType }, currencyHint: string | null): Promise<ReadResult> {
  const res = await askAi({
    kind: 'receipt',
    prompt: `${RECEIPT_PROMPT}\n\nCurrency hint (the trip's currency): ${currencyHint ?? 'unknown'}.`,
    images: [image],
    schema: receiptJsonSchema as unknown as Record<string, unknown>,
    maxTokens: 2500,
    effort: 'low',
  });
  if (!res.ok) return res;
  const parsed = ReceiptSchema.safeParse(res.data);
  return parsed.success ? { ok: true, receipt: parsed.data } : { ok: false, reason: 'unreadable' };
}

Deno.serve((req) => {
  const admin = adminClient();
  return handleScan(
    req,
    {
      ...quotaDeps(admin),
      monthlyLimit: envNumber('AI_SCAN_MONTHLY_LIMIT', 60),
      perMinute: envNumber('AI_SCAN_PER_USER_PER_MINUTE', 6),
      maxImageBytes: 5 * 1024 * 1024,
      download: async (authorization, path) => {
        const { data, error } = await userClient(authorization).storage.from('receipts').download(path);
        if (error || !data) return null;
        return new Uint8Array(await data.arrayBuffer());
      },
      read: readReceipt,
      background: backgroundRunner(),
      inlineWaitMs: inlineWaitMs(),
      ipAllowed,
      newRequestId: () => crypto.randomUUID(),
      log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
    },
    clientIp(req),
  );
});
