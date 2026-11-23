import { describe, expect, it, vi } from 'vitest';

import { expoMessages, handlePush, type PushDeps, type PushNotification } from '../../supabase/functions/_shared/push.ts';

const ID = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
const n: PushNotification = { id: ID, user_id: '2c9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', kind: 'arrival', title: 'Cleo arrived', body: 'At Hotel Artemide', data: { trip_id: 't1' } };
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://functions/send-push', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

function deps(over: Partial<PushDeps> = {}) {
  const log = vi.fn();
  const d = {
    webhookSecret: null,
    claim: vi.fn(async (id: string) => (id === ID ? n : null)),
    tokens: vi.fn(async () => ['ExponentPushToken[a]', 'ExponentPushToken[b]']),
    send: vi.fn(async (messages: unknown[]) => ({ ok: true, status: 200, tickets: messages.map(() => ({ status: 'ok' as const })) })),
    forget: vi.fn(async () => {}),
    ...over,
    log,
  };
  return d;
}

describe('push delivery (send-push)', () => {
  it('the database asks with the id: claimed once, sent to each phone', async () => {
    const d = deps();
    const res = await handlePush(post({ id: ID }), d);
    expect(await res.json()).toEqual({ sent: 2, removed: 0 });
    expect(d.claim).toHaveBeenCalledWith(ID);
    expect(d.send).toHaveBeenCalledWith(expoMessages(n, ['ExponentPushToken[a]', 'ExponentPushToken[b]']));
    expect(expoMessages(n, ['x'])[0]).toEqual({
      to: 'x',
      title: 'Cleo arrived',
      body: 'At Hotel Artemide',
      sound: 'default',
      data: { trip_id: 't1', kind: 'arrival', notification_id: ID },
      channelId: 'default',
    });
  });

  it('nothing to claim (unknown, already pushed or old): nothing is sent', async () => {
    const d = deps({ claim: vi.fn(async () => null) });
    expect(await (await handlePush(post({ id: ID }), d)).json()).toEqual({ sent: 0, skipped: true });
    expect(d.send).not.toHaveBeenCalled();
  });

  it('no phone: nothing is sent', async () => {
    const d = deps({ tokens: vi.fn(async () => []) });
    expect(await (await handlePush(post({ id: ID }), d)).json()).toEqual({ sent: 0 });
    expect(d.send).not.toHaveBeenCalled();
  });

  it('uninstalled apps’ tokens are forgotten', async () => {
    const d = deps({
      send: vi.fn(async () => ({ ok: true, status: 200, tickets: [{ status: 'ok' as const }, { status: 'error' as const, details: { error: 'DeviceNotRegistered' } }] })),
    });
    expect(await (await handlePush(post({ id: ID }), d)).json()).toEqual({ sent: 1, removed: 1 });
    expect(d.forget).toHaveBeenCalledWith(['ExponentPushToken[b]']);
  });

  it('Expo down: 502, and logs say so without the text', async () => {
    const d = deps({ send: vi.fn(async () => ({ ok: false, status: 503, tickets: [] })) });
    expect((await handlePush(post({ id: ID }), d)).status).toBe(502);
    expect(d.log).toHaveBeenCalledWith('push_failed', { kind: 'arrival', status: 503 });
    expect(JSON.stringify(d.log.mock.calls)).not.toContain('Cleo');
  });

  it('a dashboard webhook needs the shared secret', async () => {
    const webhook = { type: 'INSERT', table: 'notifications', record: { id: ID } };
    expect((await handlePush(post(webhook), deps())).status).toBe(401);
    expect((await handlePush(post(webhook, { 'x-webhook-secret': 'nope' }), deps({ webhookSecret: 'right' }))).status).toBe(401);
    const ok = deps({ webhookSecret: 'right' });
    expect(await (await handlePush(post(webhook, { 'x-webhook-secret': 'right' }), ok)).json()).toEqual({ sent: 2, removed: 0 });
    expect(await (await handlePush(post({ ...webhook, type: 'UPDATE' }, { 'x-webhook-secret': 'right' }), ok)).json()).toEqual({ ignored: true });
  });

  it('bad requests', async () => {
    expect((await handlePush(new Request('http://functions/send-push'), deps())).status).toBe(405);
    expect((await handlePush(post('not json'), deps())).status).toBe(400);
    expect((await handlePush(post({ id: 'x' }), deps())).status).toBe(400);
    expect((await handlePush(post({}), deps())).status).toBe(400);
  });
});
