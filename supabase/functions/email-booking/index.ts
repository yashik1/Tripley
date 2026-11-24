// Forwarded booking emails, from Postmark's inbound webhook.
//
// In Postmark (Servers -> your server -> Default Inbound Stream -> Settings):
// Webhook URL https://postmark:<INBOUND_WEBHOOK_SECRET>@<supabase api>/functions/v1/email-booking
// Each person's address is the server's inbound address with "+<token>" (the
// app shows it: EXPO_PUBLIC_INBOUND_ADDRESS on the web service). See
// _shared/email-booking.ts for what happens to an email.
//
// Needs INBOUND_WEBHOOK_SECRET (a long random password); without it every
// email is refused. Optional: EMAIL_DAILY_LIMIT (20 emails per person a day),
// and the AI settings read-booking uses.

import { askAi, backgroundRunner } from '../_shared/ai-provider.ts';
import { quotaDeps } from '../_shared/ai-quota.ts';
import { BOOKING_PROMPT, bookingJsonSchema } from '../_shared/booking.ts';
import { emailPrompt, handleEmailBooking, type Claim } from '../_shared/email-booking.ts';
import { envNumber } from '../_shared/env.ts';
import { pdfText } from '../_shared/pdf-text.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve((req) => {
  const admin = adminClient();
  const quota = quotaDeps(admin);
  return handleEmailBooking(req, {
    secret: Deno.env.get('INBOUND_WEBHOOK_SECRET')?.trim() || null,
    monthlyLimit: envNumber('AI_SCAN_MONTHLY_LIMIT', 60),
    perMinute: envNumber('AI_SCAN_PER_USER_PER_MINUTE', 6),
    dailyLimit: envNumber('EMAIL_DAILY_LIMIT', 20),
    claim: async (token, messageId, dailyLimit) => {
      const { data, error } = await admin.rpc('email_inbox_claim', { p_token: token, p_message_id: messageId, p_daily_limit: dailyLimit });
      if (error) throw error;
      return data as Claim;
    },
    reserve: quota.reserve,
    finish: quota.finish,
    release: quota.release,
    read: (text, context) =>
      askAi({
        kind: 'booking_email',
        prompt: emailPrompt(BOOKING_PROMPT, text, context),
        schema: bookingJsonSchema as unknown as Record<string, unknown>,
        maxTokens: 1500,
        effort: 'low',
      }),
    pdfText,
    upload: async (path, pdf) => {
      const { error } = await admin.storage.from('trip-docs').upload(path, pdf, { contentType: 'application/pdf', upsert: false });
      return !error;
    },
    discard: async (path) => {
      await admin.storage.from('trip-docs').remove([path]);
    },
    save: async (userId, tripId, booking, doc) => {
      const { data, error } = await admin.rpc('save_email_booking', {
        p_user: userId,
        p_trip: tripId,
        p_booking: booking,
        p_doc_path: doc?.path ?? null,
        p_doc_name: doc?.name ?? null,
        p_doc_bytes: doc?.bytes ?? null,
      });
      if (error) throw error;
      return data as { booking_id: string; document: boolean };
    },
    failed: async (userId, tripId, body) => {
      const { error } = await admin.rpc('email_booking_failed', { p_user: userId, p_trip: tripId, p_body: body });
      if (error) throw error;
    },
    newRequestId: () => crypto.randomUUID(),
    background: backgroundRunner(),
    log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
  });
});
