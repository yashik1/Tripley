/**
 * Opt-in usage analytics (PostHog), without PostHog's SDK: which screens and
 * features are used, nothing else. Pure functions here; the app side is
 * src/lib/analytics.ts.
 *
 * What an event holds: its name (a screen's route pattern such as
 * /trip/[id]/map, or a feature from FEATURES), the platform and app version,
 * and a random id made for this install when the person says yes (deleted when
 * they say no). Never the account, a name, a location, a bill or anything typed.
 * No person profiles and no IP-based location (PostHog's $process_person_profile
 * and $geoip_disable).
 */

/** The only feature events the app sends. */
export const FEATURES = ['trip_created', 'bill_saved', 'stop_added', 'poll_created', 'feedback_sent', 'invite_shared', 'trip_shared'] as const;
export type Feature = (typeof FEATURES)[number];

export type Consent = 'yes' | 'no' | null;

export type AnalyticsEvent = {
  event: string;
  distinct_id: string;
  timestamp: string;
  properties: Record<string, string | boolean>;
};

export type AnalyticsConfig = { apiKey: string; host: string };

/** The project key and host, or null when analytics isn't set up (then nothing is ever sent). */
export function analyticsConfig(apiKey: string | undefined, host: string | undefined): AnalyticsConfig | null {
  const key = (apiKey ?? '').trim();
  if (!/^phc_[A-Za-z0-9]{20,}$/.test(key)) return null;
  let origin = 'https://eu.i.posthog.com';
  try {
    if (host?.trim()) {
      const u = new URL(host.trim());
      if (u.protocol !== 'https:') return null;
      origin = u.origin;
    }
  } catch {
    return null;
  }
  return { apiKey: key, host: origin };
}

export function parseConsent(raw: string | null | undefined): Consent {
  return raw === 'yes' || raw === 'no' ? raw : null;
}

/** One event, or null when it may not be sent (no consent, no id, not an allowed name). */
export function analyticsEvent(
  kind: { screen: string } | { feature: string; detail?: string },
  ctx: { consent: Consent; installId: string | null; platform: string; appVersion: string | null; now?: Date },
): AnalyticsEvent | null {
  if (ctx.consent !== 'yes' || !ctx.installId) return null;
  const base: Record<string, string | boolean> = {
    $process_person_profile: false,
    $geoip_disable: true,
    platform: ctx.platform,
    ...(ctx.appVersion ? { app_version: ctx.appVersion } : {}),
  };
  const timestamp = (ctx.now ?? new Date()).toISOString();
  if ('screen' in kind) {
    if (!/^\/[A-Za-z0-9/_[\]-]{0,119}$/.test(kind.screen) || /\d/.test(kind.screen.replace(/\[[^\]]*\]/g, ''))) return null;
    return { event: '$screen', distinct_id: ctx.installId, timestamp, properties: { ...base, $screen_name: kind.screen } };
  }
  if (!(FEATURES as readonly string[]).includes(kind.feature)) return null;
  const properties = { ...base };
  if (kind.detail && /^[a-z_]{1,24}$/.test(kind.detail)) properties.detail = kind.detail;
  return { event: kind.feature, distinct_id: ctx.installId, timestamp, properties };
}

/** The request body for PostHog's batch endpoint. */
export function batchBody(cfg: AnalyticsConfig, events: AnalyticsEvent[]): string {
  return JSON.stringify({ api_key: cfg.apiKey, batch: events });
}
