// Delivers new notifications as push notifications through Expo's push
// service (APNs on iPhone, FCM on Android). The database asks for each one
// (migration 20261207000000_push_delivery); see _shared/push.ts for how a
// call is checked and why each notification is pushed at most once.
//
// Optional: EXPO_ACCESS_TOKEN (if "enhanced push security" is on in Expo),
// PUSH_WEBHOOK_SECRET (only for a Supabase dashboard webhook instead).

import { handlePush, type ExpoTicket, type PushNotification } from '../_shared/push.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve((req) => {
  const admin = adminClient();
  return handlePush(req, {
    webhookSecret: Deno.env.get('PUSH_WEBHOOK_SECRET')?.trim() || null,
    claim: async (id) => {
      const { data, error } = await admin.rpc('claim_notification_push', { p_id: id });
      if (error) throw error;
      const rows = (data ?? []) as PushNotification[];
      return rows[0] ?? null;
    },
    tokens: async (userId) => {
      const { data, error } = await admin.from('push_tokens').select('token').eq('user_id', userId).in('platform', ['ios', 'android']);
      if (error) throw error;
      return (data ?? []).map((t: { token: string }) => t.token);
    },
    send: async (messages) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
      const expoToken = Deno.env.get('EXPO_ACCESS_TOKEN');
      if (expoToken) headers.Authorization = `Bearer ${expoToken}`;
      const res = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers, body: JSON.stringify(messages) });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, status: res.status, tickets: [] };
      }
      const { data } = (await res.json()) as { data: ExpoTicket[] };
      return { ok: true, status: res.status, tickets: data ?? [] };
    },
    forget: async (tokens) => {
      await admin.from('push_tokens').delete().in('token', tokens);
    },
    log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
  });
});
