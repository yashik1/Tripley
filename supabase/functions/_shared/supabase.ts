import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireEnv } from './env.ts';
import { keyFromMap } from './keys.ts';

export { isUuid } from './http.ts';

function key(single: string[], map: string): string {
  for (const name of single) {
    const v = Deno.env.get(name);
    if (v) return v;
  }
  return keyFromMap(Deno.env.get(map)) ?? requireEnv(single[single.length - 1]);
}

/** Service-role client: bypasses RLS. Only use after checking who the caller is. */
export function adminClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), key(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'], 'SUPABASE_SECRET_KEYS'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client that acts as the calling user, so Row Level Security applies. */
export function userClient(authorization: string): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), key(['SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY'], 'SUPABASE_PUBLISHABLE_KEYS'), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
