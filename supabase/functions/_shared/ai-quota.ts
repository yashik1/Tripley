// The database side of the AI helpers, shared by scan-receipt, read-booking
// and plan-draft: who is asking, and the monthly allowance (reserve one
// request, keep it when done, give it back with the reason when it fails).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReserveResult } from './scan.ts';

export function quotaDeps(admin: SupabaseClient) {
  return {
    userIdFor: async (jwt: string): Promise<string | null> => {
      const { data, error } = await admin.auth.getUser(jwt);
      return error || !data.user ? null : data.user.id;
    },
    reserve: async (a: { userId: string; requestId: string; tripId: string; path: string; limit: number; perMinute: number }): Promise<ReserveResult> => {
      const { data, error } = await admin.rpc('reserve_ai_scan', {
        p_user: a.userId,
        p_request: a.requestId,
        p_trip: a.tripId,
        p_path: a.path,
        p_limit: a.limit,
        p_per_minute: a.perMinute,
      });
      if (error) throw error;
      return data as ReserveResult;
    },
    finish: async (userId: string, requestId: string, result: unknown): Promise<void> => {
      const { error } = await admin.rpc('finish_ai_scan', { p_user: userId, p_request: requestId, p_result: result });
      if (error) throw error;
    },
    release: async (userId: string, requestId: string, failure: { code: string; message: string }): Promise<void> => {
      const { error } = await admin.rpc('fail_ai_scan', { p_user: userId, p_request: requestId, p_code: failure.code, p_message: failure.message });
      if (error) throw error;
    },
  };
}
