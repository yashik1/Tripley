import { describe, expect, it, vi } from 'vitest';

import { crashEnvelope, crashUrl, parseDsn, parseStack, scrub, sendCrash } from '../../supabase/functions/_shared/crash.ts';

const DSN = 'https://abc123public@o4500.ingest.de.sentry.io/4501234';

describe('crash reports', () => {
  it('reads a Sentry DSN; anything else turns reports off', () => {
    expect(parseDsn(DSN)).toEqual({ endpoint: 'https://o4500.ingest.de.sentry.io/api/4501234/envelope/', publicKey: 'abc123public', projectId: '4501234', origin: 'https://o4500.ingest.de.sentry.io' });
    for (const bad of ['', undefined, 'http://k@x.io/1', 'https://x.io/1', 'https://k@x.io/project', 'not a url']) expect(parseDsn(bad)).toBeNull();
    expect(crashUrl(parseDsn(DSN)!)).toBe('https://o4500.ingest.de.sentry.io/api/4501234/envelope/?sentry_version=7&sentry_key=abc123public&sentry_client=tripley-lite%2F1.0');
  });

  it('scrubs what could be personal: emails, coordinates, phone numbers, tokens, query strings', () => {
    expect(scrub('Failed for ana@example.com at 41.14961,-8.61099')).toBe('Failed for [email] at [number],[number]');
    expect(scrub('Call +351 912 345 678 now')).toBe('Call [number] now');
    expect(scrub('GET https://api.met.no/weatherapi/x?lat=41.15&lon=-8.61 failed')).toBe('GET https://api.met.no/weatherapi/x failed');
    // A JWT-shaped string, its three parts kept apart so secret scanners don't flag it.
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'abc123def456'].join('.');
    expect(scrub(`bearer ${jwt}`)).toBe('bearer [token]');
    expect(scrub('ExponentPushToken[xxxxxxxxxxxx] gone')).toBe('[push token] gone');
    expect(scrub('Cannot read properties of undefined (reading map)')).toBe('Cannot read properties of undefined (reading map)');
  });

  it('turns stack lines into frames, innermost last', () => {
    const stack = [
      'TypeError: x is undefined',
      '    at total (https://app.example/_expo/static/js/web/entry-abc.js:12:345)',
      '    at https://app.example/_expo/static/js/web/entry-abc.js:20:1',
      'render@https://app.example/node_modules/react.js:1:2',
      'not a frame',
    ].join('\n');
    expect(parseStack(stack)).toEqual([
      { function: 'render', filename: 'https://app.example/node_modules/react.js', lineno: 1, colno: 2, in_app: false },
      { function: undefined, filename: 'https://app.example/_expo/static/js/web/entry-abc.js', lineno: 20, colno: 1, in_app: true },
      { function: 'total', filename: 'https://app.example/_expo/static/js/web/entry-abc.js', lineno: 12, colno: 345, in_app: true },
    ]);
    expect(parseStack(undefined)).toEqual([]);
  });

  it('an envelope holds the error, release, platform and screen, and nothing about the person', () => {
    const dsn = parseDsn(DSN)!;
    const err = new TypeError('Bill for ben@example.com failed');
    const lines = crashEnvelope(err, { release: 'tripley@1.0.0', environment: 'production', platform: 'android', screen: '/trip/[id]/bill/new' }, dsn, new Date('2026-11-23T00:00:00Z')).split('\n');
    expect(lines).toHaveLength(3);
    const head = JSON.parse(lines[0]);
    expect(head).toMatchObject({ sent_at: '2026-11-23T00:00:00.000Z', dsn: 'https://abc123public@o4500.ingest.de.sentry.io/4501234' });
    expect(JSON.parse(lines[1])).toEqual({ type: 'event' });
    const event = JSON.parse(lines[2]);
    expect(event).toMatchObject({
      event_id: head.event_id,
      level: 'error',
      release: 'tripley@1.0.0',
      environment: 'production',
      tags: { platform: 'android', source: 'app', screen: '/trip/[id]/bill/new' },
      exception: { values: [{ type: 'TypeError', value: 'Bill for [email] failed' }] },
    });
    expect(event.event_id).toMatch(/^[0-9a-f]{32}$/);
    for (const field of ['user', 'request', 'contexts', 'breadcrumbs', 'extra']) expect(event).not.toHaveProperty(field);
    expect(JSON.stringify(event)).not.toContain('ben@');
  });

  it('sending never throws, and does nothing without a DSN', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await sendCrash(new Error('x'), { release: 'r', environment: 'e', platform: 'web' }, parseDsn(DSN), fetchImpl as unknown as typeof fetch)).toBe(false);
    expect(await sendCrash(new Error('x'), { release: 'r', environment: 'e', platform: 'web' }, null, fetchImpl as unknown as typeof fetch)).toBe(false);
    const ok = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 200 }));
    expect(await sendCrash('a string', { release: 'r', environment: 'e', platform: 'web' }, parseDsn(DSN), ok as unknown as typeof fetch)).toBe(true);
    expect(ok.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
  });
});
