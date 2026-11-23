/**
 * In-app feedback: what goes with a message, and what the admin page shows.
 * Only the message, the screen (as a route, without ids), the app version and
 * the platform are sent, plus a screenshot if the person adds one.
 */

export const FEEDBACK_MAX = 2000;
/** The payments milestone: groups on a real trip (see migration 20261206000000_feedback_admin). */
export const MILESTONE_GOAL = 50;

export type FeedbackItem = {
  id: string;
  message: string;
  screen: string | null;
  app_version: string | null;
  platform: 'android' | 'ios' | 'web' | null;
  screenshot_path: string | null;
  created_at: string;
  sender: string;
};

export type AdminOverview = {
  goal: number;
  /** Started trips with 3+ members and 5+ bills or plan stops on their days, without an admin on them. */
  real_trips: number;
  /** The same, with an admin on them (not counted). */
  real_trips_with_admins: number;
  people: number;
  trips: number;
  feedback_week: number;
};

/**
 * The screen a message is sent from, as a route pattern ("/trip/[id]/prepare"):
 * route groups dropped, anything that looks like an id (it has a digit, or odd
 * characters) replaced with [id]. Null when it isn't a path.
 */
export function routePattern(from: string | null | undefined): string | null {
  const raw = String(from ?? '').split(/[?#]/)[0].trim();
  if (!raw.startsWith('/')) return null;
  const parts = raw
    .split('/')
    .filter((p) => p && !/^\(.*\)$/.test(p))
    .map((p) => (/^\[[A-Za-z_.]+\]$/.test(p) ? p : /\d/.test(p) || !/^[A-Za-z_-]+$/.test(p) ? '[id]' : p));
  const route = `/${parts.join('/')}`;
  return route.length <= 120 ? route : null;
}

export function feedbackPlatform(os: string): FeedbackItem['platform'] {
  return os === 'android' || os === 'ios' || os === 'web' ? os : null;
}

export function feedbackVersion(version: string | null | undefined): string | null {
  return version && /^[0-9A-Za-z.+-]{1,40}$/.test(version) ? version : null;
}

/** "Android · 1.0.0 · /trip/[id]/map" */
export function feedbackMeta(f: Pick<FeedbackItem, 'platform' | 'app_version' | 'screen'>): string {
  const os = f.platform === 'ios' ? 'iPhone' : f.platform === 'android' ? 'Android' : f.platform === 'web' ? 'Web' : null;
  return [os, f.app_version, f.screen].filter(Boolean).join(' · ');
}

/** "12 of 50 groups on a real trip" and how far along, 0–100. */
export function milestoneProgress(o: Pick<AdminOverview, 'goal' | 'real_trips'>): { label: string; percent: number } {
  const goal = o.goal > 0 ? o.goal : MILESTONE_GOAL;
  return {
    label: `${o.real_trips} of ${goal} ${goal === 1 ? 'group' : 'groups'} on a real trip`,
    percent: Math.min(100, Math.round((o.real_trips / goal) * 100)),
  };
}
