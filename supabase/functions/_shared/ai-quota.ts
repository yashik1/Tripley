// The database side of the AI helpers, shared by scan-receipt, read-booking
// and plan-draft: who is asking, and the monthly allowance (reserve one
// request, keep it when done, give it back with the reason when it fails).

import type { SupabaseClient } from '@supabase/supabase-js';
import { describeJwt, userIdFromJwt } from './keys.ts';
import type { ReserveResult } from './scan.ts';

const logError = (event: string, fields: Record<string, string | number>) => console.error(JSON.stringify({ event, ...fields }));

/** A database call failed: log its code (never its arguments) and pass the error on. */
function rpcFailed(fn: string, error: { code?: string; message?: string; status?: number }): never {
  logError('rpc_error', { fn, code: String(error.code ?? ''), status: error.status ?? 0, message: String(error.message ?? '').slice(0, 160) });
  throw error;
}

export function quotaDeps(admin: SupabaseClient) {
  return {
    // Checked here against the project's JWT_SECRET, as Supabase's own functions
    // router does; without it, asked of the auth server.
    userIdFor: async (jwt: string): Promise<string | null> => {
      const secret = Deno.env.get('JWT_SECRET');
      if (secret && describeJwt(jwt).alg === 'HS256') {
        const id = await userIdFromJwt(jwt, secret);
        if (!id) logError('auth_check_failed', { via: 'jwt_secret', ...describeJwt(jwt) });
        return id;
      }
      const { data, error } = await admin.auth.getUser(jwt);
      if (error || !data.user) logError('auth_check_failed', { via: 'auth_server', status: error?.status ?? 0, ...describeJwt(jwt) });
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
      if (error) rpcFailed('reserve_ai_scan', error);
      return data as ReserveResult;
    },
    finish: async (userId: string, requestId: string, result: unknown): Promise<void> => {
      const { error } = await admin.rpc('finish_ai_scan', { p_user: userId, p_request: requestId, p_result: result });
      if (error) rpcFailed('finish_ai_scan', error);
    },
    release: async (userId: string, requestId: string, failure: { code: string; message: string }): Promise<void> => {
      const { error } = await admin.rpc('fail_ai_scan', { p_user: userId, p_request: requestId, p_code: failure.code, p_message: failure.message });
      if (error) rpcFailed('fail_ai_scan', error);
    },
  };
}
