/**
 * Who can use the AI helpers (receipt reading, booking reading, plan drafts).
 * The 'ai_helpers' row of the feature catalogue is the switch: free for
 * everyone (for now), Pro only, or off. The server decides for real
 * (reserve_ai_scan); this only decides what the app offers.
 */
import type { FunFeature } from './types';

/** Keep in step with public.ai_free_monthly_limit() and AI_SCAN_MONTHLY_LIMIT. */
export const AI_FREE_MONTHLY = 15;
export const AI_PRO_MONTHLY = 60;

export type AiAccess =
  | { canUse: true; plan: 'free' | 'pro'; monthly: number }
  | { canUse: false; plan: 'needs_pro' | 'off'; monthly: 0 };

export function aiAccess(catalogue: Pick<FunFeature, 'feature_key' | 'enabled' | 'minimum_plan'>[] | undefined, pro: boolean): AiAccess {
  const row = catalogue?.find((f) => f.feature_key === 'ai_helpers');
  if (row && !row.enabled) return { canUse: false, plan: 'off', monthly: 0 };
  if (pro) return { canUse: true, plan: 'pro', monthly: AI_PRO_MONTHLY };
  // Not loaded yet (or offline): offer it as free, the default; the server has the final say.
  if (!catalogue || row?.minimum_plan === 'free') return { canUse: true, plan: 'free', monthly: AI_FREE_MONTHLY };
  return { canUse: false, plan: 'needs_pro', monthly: 0 };
}

/** The AI helpers are new and run on a small model: labelled so odd results don't read as bugs. */
export const AI_BETA = 'Beta';
export const AI_BETA_NOTE = 'Beta: the AI can be slow and get things wrong, so check what it fills in.';

/** Shown while the AI reads: a small model on Tripley's own server takes its time. */
export const AI_WAIT_HINT = 'This can take a minute or two. You can keep this screen open.';
