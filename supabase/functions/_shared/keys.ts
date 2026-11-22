// Kept free of Deno so it can be unit tested.

/**
 * A key from a JSON map such as SUPABASE_SECRET_KEYS = {"default": "sb_secret_…"},
 * which is how the self-hosted functions container is given its keys.
 */
export function keyFromMap(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const map = JSON.parse(raw) as Record<string, unknown> | null;
    const key = map?.default ?? Object.values(map ?? {})[0];
    return typeof key === 'string' && key ? key : undefined;
  } catch {
    return undefined;
  }
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (s: string) => new TextEncoder().encode(s);

/** An HS256 JSON Web Token (what Supabase's classic anon and service keys are). */
export async function signJwt(payload: Record<string, unknown>, secret: string): Promise<string> {
  const head = base64url(text(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = base64url(text(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('raw', text(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, text(`${head}.${body}`)));
  return `${head}.${body}.${base64url(sig)}`;
}

/**
 * The project's API keys for the functions: from SUPABASE_SERVICE_ROLE_KEY /
 * SUPABASE_SECRET_KEY(S) and SUPABASE_ANON_KEY / SUPABASE_PUBLISHABLE_KEY(S)
 * when set, otherwise the classic keys signed with the project's JWT_SECRET
 * (short-lived, made in memory, never logged). Returns where each came from.
 */
export async function resolveKeys(
  get: (name: string) => string | undefined,
  now = Math.floor(Date.now() / 1000),
): Promise<{ service?: string; anon?: string; sources: { service: string; anon: string } }> {
  const pick = (names: string[], map: string): [string | undefined, string] => {
    for (const n of names) {
      const v = get(n);
      if (v) return [v, n];
    }
    const fromMap = keyFromMap(get(map));
    return fromMap ? [fromMap, map] : [undefined, 'none'];
  };
  let [service, serviceSource] = pick(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'], 'SUPABASE_SECRET_KEYS');
  let [anon, anonSource] = pick(['SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY'], 'SUPABASE_PUBLISHABLE_KEYS');
  const secret = get('JWT_SECRET');
  if (secret) {
    const claims = (role: string) => ({ role, iss: 'supabase', iat: now, exp: now + 3600 });
    if (!service) [service, serviceSource] = [await signJwt(claims('service_role'), secret), 'JWT_SECRET'];
    if (!anon) [anon, anonSource] = [await signJwt(claims('anon'), secret), 'JWT_SECRET'];
  }
  return { service, anon, sources: { service: serviceSource, anon: anonSource } };
}
