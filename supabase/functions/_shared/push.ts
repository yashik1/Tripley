// Push delivery (the send-push function), kept free of Deno and SDK imports so
// it can be unit tested.
//
// Each new row in public.notifications asks for its push in one of two ways:
//  * the database trigger (migration 20261207000000_push_delivery) sends
//    {"id": "<notification id>"} over Railway's private network;
//  * a Supabase dashboard webhook sends the whole row, with the header
//    x-webhook-secret: <PUSH_WEBHOOK_SECRET>.
// Either way the function first claims the notification (claim_notification_push
// marks it pushed, once, within an hour of being made) and only then sends it,
// so a notification is pushed at most once and a call naming anything else
// does nothing. Logs never include titles, bodies or tokens.

import { errorResponse, isUuid, json, safeEqual } from './http.ts';

export type PushNotification = {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
};

export type ExpoTicket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

export type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: Record<string, unknown>;
  channelId: 'default';
};

export interface PushDeps {
  /** PUSH_WEBHOOK_SECRET, for dashboard webhooks; null when not set. */
  webhookSecret: string | null;
  /** Marks the notification pushed and returns it; null when unknown, too old or already pushed. */
  claim: (id: string) => Promise<PushNotification | null>;
  /** The person's phone push tokens (iPhone and Android). */
  tokens: (userId: string) => Promise<string[]>;
  /** Sends to Expo's push service. */
  send: (messages: ExpoMessage[]) => Promise<{ ok: boolean; status: number; tickets: ExpoTicket[] }>;
  /** Forgets tokens of apps that were uninstalled. */
  forget: (tokens: string[]) => Promise<void>;
  log?: (event: string, fields: Record<string, string | number | boolean>) => void;
}

export function expoMessages(n: PushNotification, tokens: string[]): ExpoMessage[] {
  return tokens.map((to) => ({
    to,
    title: n.title,
    body: n.body,
    sound: 'default',
    data: { ...(n.data ?? {}), kind: n.kind, notification_id: n.id },
    channelId: 'default',
  }));
}

export async function handlePush(req: Request, deps: PushDeps): Promise<Response> {
  const log = deps.log ?? (() => {});
  if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST.');
  let payload: { id?: unknown; type?: unknown; table?: unknown; record?: { id?: unknown } };
  try {
    payload = await req.json();
  } catch {
    return errorResponse(400, 'bad_request', 'Send JSON.');
  }
  if (!payload || typeof payload !== 'object') return errorResponse(400, 'bad_request', 'Send JSON.');

  let id: unknown;
  if ('id' in payload) {
    id = payload.id;
  } else if (payload.type !== undefined || payload.record !== undefined) {
    // A dashboard webhook: only with the shared secret, and only new notifications.
    const given = req.headers.get('x-webhook-secret') ?? '';
    if (!deps.webhookSecret || !safeEqual(given, deps.webhookSecret)) return errorResponse(401, 'unauthorized', 'Bad secret.');
    if (payload.type !== 'INSERT' || payload.table !== 'notifications') return json({ ignored: true });
    id = payload.record?.id;
  }
  if (!isUuid(id)) return errorResponse(400, 'bad_request', 'Which notification?');

  const n = await deps.claim(id);
  if (!n) {
    log('push_skipped', { reason: 'not_pending' });
    return json({ sent: 0, skipped: true });
  }
  const tokens = await deps.tokens(n.user_id);
  if (!tokens.length) {
    log('push_no_device', { kind: n.kind });
    return json({ sent: 0 });
  }
  const res = await deps.send(expoMessages(n, tokens));
  if (!res.ok) {
    log('push_failed', { kind: n.kind, status: res.status });
    return errorResponse(502, 'push_failed', 'Push service error.');
  }
  const dead = res.tickets
    .map((t, i) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? tokens[i] : null))
    .filter((t): t is string => t !== null);
  if (dead.length) await deps.forget(dead);
  const sent = res.tickets.filter((t) => t.status === 'ok').length;
  log('push_sent', { kind: n.kind, sent, removed: dead.length });
  return json({ sent, removed: dead.length });
}
