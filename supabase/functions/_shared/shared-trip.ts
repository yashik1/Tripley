/**
 * A trip's public link (/s/<code>): what the shared_trip() database function
 * lets the page show, with short-lived signed links for the photos its maker
 * chose (the photos stay in the private bucket). Callable signed out: the
 * code is the key. Pure apart from the injected dependencies, so it runs in
 * the unit tests.
 */

export type SharedPlanDay = { day: number; date: string | null; stops: string[] };
export type SharedTrip = {
  code: string;
  name: string;
  destination: string | null;
  theme: string | null;
  place_photo: { url: string; page: string | null; credit: string | null } | null;
  starts_on: string | null;
  ends_on: string | null;
  days: number | null;
  stops: number;
  plan: SharedPlanDay[] | null;
  /** Signed links to the chosen photos, valid for PHOTO_LINK_SECONDS. */
  photos: string[];
  shared_at: string;
};

/** How long the photo links last: longer than the web server keeps a page. */
export const PHOTO_LINK_SECONDS = 3600;
export const SHARE_CODE = /^[0-9a-f]{16}$/;

type Raw = Record<string, unknown>;

export type SharedTripDeps = {
  /** shared_trip(code), as the service role; null for an unknown or turned-off link. */
  lookup: (code: string) => Promise<Raw | null>;
  /** Signed links for these storage paths, in order (null where one couldn't be made). */
  signPhotos: (paths: string[]) => Promise<(string | null)[]>;
  allow: (ip: string) => boolean;
};

export type SharedTripAnswer =
  | { status: 200; body: { trip: SharedTrip } }
  | { status: 400 | 404 | 429 | 502; body: { error: { code: string; message: string } } };

const fail = (status: 400 | 404 | 429 | 502, code: string, message: string): SharedTripAnswer => ({ status, body: { error: { code, message } } });
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

export async function sharedTrip(body: Raw, ip: string, deps: SharedTripDeps): Promise<SharedTripAnswer> {
  const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
  if (!SHARE_CODE.test(code)) return fail(400, 'BAD_REQUEST', 'Which link?');
  if (!deps.allow(ip)) return fail(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  let raw: Raw | null;
  try {
    raw = await deps.lookup(code);
  } catch {
    return fail(502, 'UNAVAILABLE', 'This link can’t be opened right now. Try again later.');
  }
  if (!raw || typeof raw !== 'object') return fail(404, 'NOT_FOUND', 'This link was turned off or doesn’t exist.');

  const paths = Array.isArray(raw.photos) ? raw.photos.filter((p): p is string => typeof p === 'string').slice(0, 12) : [];
  let photos: string[] = [];
  if (paths.length) {
    try {
      photos = (await deps.signPhotos(paths)).filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
    } catch {
      photos = [];
    }
  }
  const photo = raw.place_photo && typeof raw.place_photo === 'object' ? (raw.place_photo as Raw) : null;
  const plan = Array.isArray(raw.plan)
    ? raw.plan
        .filter((d): d is Raw => !!d && typeof d === 'object')
        .map((d) => ({
          day: Number(d.day) || 0,
          date: text(d.date),
          stops: Array.isArray(d.stops) ? d.stops.filter((s): s is string => typeof s === 'string') : [],
        }))
    : null;
  return {
    status: 200,
    body: {
      trip: {
        code,
        name: text(raw.name) ?? 'A trip',
        destination: text(raw.destination),
        theme: text(raw.theme),
        place_photo: photo && text(photo.url)?.startsWith('https://upload.wikimedia.org/') ? { url: String(photo.url), page: text(photo.page), credit: text(photo.credit) } : null,
        starts_on: text(raw.starts_on),
        ends_on: text(raw.ends_on),
        days: typeof raw.days === 'number' ? raw.days : null,
        stops: typeof raw.stops === 'number' ? raw.stops : 0,
        plan,
        photos,
        shared_at: text(raw.shared_at) ?? '',
      },
    },
  };
}

/** Points a signed storage link at the public API address instead of the internal one. */
export function publicLink(signed: string, publicBase: string | null): string {
  if (!publicBase) return signed;
  try {
    const u = new URL(signed);
    const base = new URL(publicBase);
    return `${base.origin}${u.pathname}${u.search}`;
  } catch {
    return signed;
  }
}
