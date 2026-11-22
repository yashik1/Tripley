import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireEnv } from './env.ts';
import { resolveKeys } from './keys.ts';

export { isUuid } from './http.ts';

// Worked out once per worker (see keys.ts); only where they came from is logged.
const keys = await resolveKeys((name) => Deno.env.get(name));
console.log(JSON.stringify({ event: 'supabase_keys', ...keys.sources }));

function need(key: string | undefined, what: string): string {
  if (!key) throw new Error(`No ${what} key: set JWT_SECRET or the key variables`);
  return key;
}

/** Service-role client: bypasses RLS. Only use after checking who the caller is. */
export function adminClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), need(keys.service, 'service'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client that acts as the calling user, so Row Level Security applies. */
export function userClient(authorization: string): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), need(keys.anon, 'anon'), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
