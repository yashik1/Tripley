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
