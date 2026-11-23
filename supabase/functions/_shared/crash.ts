/**
 * Crash reports to Sentry, without Sentry's SDK: an error becomes one event
 * posted to Sentry's envelope endpoint. Pure functions here (no React Native,
 * no Deno), so the app, the web and the edge functions share them and they're
 * unit tested.
 *
 * What a report holds: the error's type, its message and stack (scrubbed), the
 * release, the platform and the screen as a route pattern. Never the person,
 * their trips, bills, locations, emails or phone numbers: scrub() removes
 * anything that looks like one, and query strings from addresses.
 */

export type Dsn = { endpoint: string; publicKey: string; projectId: string; origin: string };

/** "https://<key>@o1.ingest.de.sentry.io/123" → where to post and with which key; null when not a DSN. */
export function parseDsn(raw: string | null | undefined): Dsn | null {
  try {
    const u = new URL(String(raw ?? '').trim());
    const projectId = u.pathname.replace(/^\/+|\/+$/g, '');
    if (u.protocol !== 'https:' || !u.username || !/^\d+$/.test(projectId)) return null;
    return { endpoint: `${u.origin}/api/${projectId}/envelope/`, publicKey: u.username, projectId, origin: u.origin };
  } catch {
    return null;
  }
}

/** Removes what could be personal: emails, phone numbers, coordinates, tokens, query strings. */
export function scrub(text: string): string {
  return text
    .replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'")]*/g, '$1') // query strings and fragments (filters, map points, keys)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
    .replace(/(ExponentPushToken|ExpoPushToken)\[[^\]]*\]/g, '[push token]')
    .replace(/-?\d{1,3}\.\d{4,}/g, '[number]') // latitudes, longitudes and other precise decimals
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[number]') // phone numbers, IBAN digits, long ids
    .slice(0, 2000);
}

type Frame = { function?: string; filename?: string; lineno?: number; colno?: number; in_app?: boolean };

/** Hermes, V8 and Safari/Firefox stack lines → Sentry frames (innermost last, as Sentry wants). */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split('\n').slice(0, 50)) {
    const v8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    const gecko = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/.exec(line);
    const m = v8 ?? gecko;
    if (!m) continue;
    const filename = scrub(m[2]);
    frames.push({
      function: m[1] ? scrub(m[1]).slice(0, 200) : undefined,
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !/node_modules|native code/.test(filename),
    });
  }
  return frames.reverse();
}

export type CrashContext = {
  release: string;
  environment: string;
  platform: string;
  /** The screen as a route pattern, e.g. /trip/[id]/map. */
  screen?: string | null;
  /** Where it happened: "app", "web", "functions/send-push". */
  source?: string;
};

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** The envelope (three JSON lines) for one error. */
export function crashEnvelope(error: unknown, ctx: CrashContext, dsn: Dsn, now = new Date()): string {
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Non-error thrown');
  const eventId = hex(32);
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: 'javascript',
    level: 'error',
    release: ctx.release,
    environment: ctx.environment,
    tags: { platform: ctx.platform, source: ctx.source ?? 'app', ...(ctx.screen ? { screen: ctx.screen } : {}) },
    exception: {
      values: [{ type: scrub(e.name || 'Error').slice(0, 100), value: scrub(e.message || ''), stacktrace: { frames: parseStack(e.stack) } }],
    },
  };
  return [
    JSON.stringify({ event_id: eventId, sent_at: now.toISOString(), dsn: `${dsn.origin.replace('://', `://${dsn.publicKey}@`)}/${dsn.projectId}` }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n');
}

/**
 * Where to post: the key in the address and plain text, as Sentry's browser SDK
 * does, so browsers send it without a CORS preflight. The key is public by design.
 */
export function crashUrl(dsn: Dsn, client = 'tripley-lite/1.0'): string {
  return `${dsn.endpoint}?sentry_version=7&sentry_key=${encodeURIComponent(dsn.publicKey)}&sentry_client=${encodeURIComponent(client)}`;
}

/** Sends one report; never throws (a crash report must not cause another). */
export async function sendCrash(error: unknown, ctx: CrashContext, dsn: Dsn | null, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!dsn) return false;
  try {
    const res = await fetchImpl(crashUrl(dsn), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: crashEnvelope(error, ctx, dsn) });
    return res.ok;
  } catch {
    return false;
  }
}
