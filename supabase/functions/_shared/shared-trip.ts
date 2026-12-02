/**
 * A trip's public link (/s/<code>): what the shared_trip() database function
 * lets the page show. Callable signed out: the code is the key. The photos its
 * maker chose stay in the private bucket and are never handed out as links:
 * the web server asks for each one by number (sharedPhoto), and every such
 * request checks the link is still live, so turning a link off stops its
 * photos at once. Pure apart from the injected dependencies, so it runs in the
 * unit tests.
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
  /** How many chosen photos there are; the web server fetches each by number (sharedPhoto). */
  photos: number;
  shared_at: string;
};

/** Image types a shared photo may be served as (anything else isn't served). */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_PHOTOS = 12;
export const SHARE_CODE = /^(?:[0-9a-f]{16}|[0-9a-f]{32})$/;

type Raw = Record<string, unknown>;

export type SharedTripDeps = {
  /** shared_trip(code), as the service role; null for an unknown or turned-off link. */
  lookup: (code: string) => Promise<Raw | null>;
  /** One photo from the private bucket, or null if it can't be read. */
  download: (path: string) => Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null>;
  allow: (ip: string) => boolean | Promise<boolean>;
};

type Failure = { status: 400 | 404 | 429 | 502; body: { error: { code: string; message: string } } };
export type SharedTripAnswer = { status: 200; body: { trip: SharedTrip } } | Failure;
export type SharedPhotoAnswer = { status: 200; photo: { bytes: Uint8Array<ArrayBuffer>; type: string } } | Failure;

const fail = (status: Failure['status'], code: string, message: string): Failure => ({ status, body: { error: { code, message } } });
const NOT_FOUND = () => fail(404, 'NOT_FOUND', 'This link was turned off or doesn’t exist.');
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

/** The link, if it's live now: its code, what shared_trip() returned and its photos' storage paths. */
async function live(body: Raw, ip: string, deps: SharedTripDeps): Promise<{ code: string; raw: Raw; paths: string[] } | Failure> {
  const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
  if (!SHARE_CODE.test(code)) return fail(400, 'BAD_REQUEST', 'Which link?');
  if (!(await deps.allow(ip))) return fail(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  let raw: Raw | null;
  try {
    raw = await deps.lookup(code);
  } catch {
    return fail(502, 'UNAVAILABLE', 'This link can’t be opened right now. Try again later.');
  }
  if (!raw || typeof raw !== 'object') return NOT_FOUND();
  const paths = Array.isArray(raw.photos) ? raw.photos.filter((p): p is string => typeof p === 'string').slice(0, MAX_PHOTOS) : [];
  return { code, raw, paths };
}

export async function sharedTrip(body: Raw, ip: string, deps: SharedTripDeps): Promise<SharedTripAnswer> {
  const found = await live(body, ip, deps);
  if ('status' in found) return found;
  const { code, raw, paths } = found;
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
        photos: paths.length,
        shared_at: text(raw.shared_at) ?? '',
      },
    },
  };
}

/**
 * Photo number `photo` of a live link, read from the private bucket. Asked for
 * on every request, so a link that's turned off or expired stops serving its
 * photos at once; nothing outside the link's chosen photos can be named.
 */
export async function sharedPhoto(body: Raw, ip: string, deps: SharedTripDeps): Promise<SharedPhotoAnswer> {
  const n = body.photo;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= MAX_PHOTOS) return fail(400, 'BAD_REQUEST', 'Which photo?');
  const found = await live(body, ip, deps);
  if ('status' in found) return found;
  const path = found.paths[n];
  if (!path) return NOT_FOUND();
  let file: { bytes: Uint8Array<ArrayBuffer>; type: string } | null;
  try {
    file = await deps.download(path);
  } catch {
    return fail(502, 'UNAVAILABLE', 'This photo can’t be shown right now.');
  }
  const type = (file?.type ?? '').split(';')[0].trim().toLowerCase();
  if (!file || !file.bytes.length || !PHOTO_TYPES.includes(type)) return NOT_FOUND();
  return { status: 200, photo: { bytes: file.bytes, type } };
}
