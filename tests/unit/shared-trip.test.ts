import { describe, expect, it } from 'vitest';

import { publicLink, sharedTrip, type SharedTripDeps } from '../../supabase/functions/_shared/shared-trip.ts';

const CODE = '0123456789abcdef';
// What shared_trip() returns for a link with the plan and two photos.
const ROW = {
  code: CODE,
  name: 'Lisbon with friends',
  destination: 'Lisbon, Portugal',
  theme: 'city',
  place_photo: { url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Lisbon.jpg', page: 'https://commons.wikimedia.org/wiki/File:Lisbon.jpg', credit: 'Photo: Jo' },
  starts_on: null,
  ends_on: null,
  days: 5,
  stops: 3,
  plan: [{ day: 1, date: null, stops: ['Sunset at Miradouro'] }],
  photos: ['trip/a.jpg', 'trip/b.jpg'],
  shared_at: '2026-11-28T10:00:00Z',
};

function deps(over: Partial<SharedTripDeps> = {}) {
  const looked: string[] = [];
  const signed: string[][] = [];
  const d: SharedTripDeps = {
    lookup: async (code) => {
      looked.push(code);
      return code === CODE ? ROW : null;
    },
    signPhotos: async (paths) => {
      signed.push(paths);
      return paths.map((p) => `https://api.example.com/storage/v1/object/sign/trip-photos/${p}?token=t`);
    },
    allow: () => true,
    ...over,
  };
  return { d, looked, signed };
}

describe('the shared-trip function', () => {
  it('a live link: what was chosen, with signed links for the chosen photos only', async () => {
    const { d, signed } = deps();
    const answer = await sharedTrip({ code: CODE.toUpperCase() }, '1.2.3.4', d);
    expect(answer.status).toBe(200);
    const trip = (answer.body as { trip: Record<string, unknown> }).trip;
    expect(trip).toMatchObject({ code: CODE, name: 'Lisbon with friends', days: 5, stops: 3, plan: ROW.plan });
    expect(signed).toEqual([['trip/a.jpg', 'trip/b.jpg']]);
    expect(trip.photos).toEqual([
      'https://api.example.com/storage/v1/object/sign/trip-photos/trip/a.jpg?token=t',
      'https://api.example.com/storage/v1/object/sign/trip-photos/trip/b.jpg?token=t',
    ]);
    // The storage paths themselves aren't handed out.
    expect(JSON.stringify(trip)).not.toContain('"trip/a.jpg"');
  });

  it('a photo that can’t be signed is left out; no photos, no signing', async () => {
    const some = deps({ signPhotos: async (paths) => paths.map((p, i) => (i === 0 ? null : `https://x/${p}`)) });
    expect(((await sharedTrip({ code: CODE }, 'ip', some.d)).body as { trip: { photos: string[] } }).trip.photos).toEqual(['https://x/trip/b.jpg']);
    const none = deps({ lookup: async () => ({ ...ROW, photos: [] }) });
    await sharedTrip({ code: CODE }, 'ip', none.d);
    expect(none.signed).toEqual([]);
  });

  it('only a Wikimedia destination photo', async () => {
    const odd = deps({ lookup: async () => ({ ...ROW, place_photo: { url: 'https://evil.example/x.jpg', page: null, credit: null } }) });
    expect(((await sharedTrip({ code: CODE }, 'ip', odd.d)).body as { trip: { place_photo: unknown } }).trip.place_photo).toBeNull();
  });

  it('refuses a bad code before asking the database; 404 for an unknown or turned-off link', async () => {
    const { d, looked } = deps();
    expect((await sharedTrip({ code: "x' or 1=1" }, 'ip', d)).status).toBe(400);
    expect((await sharedTrip({}, 'ip', d)).status).toBe(400);
    expect(looked).toEqual([]);
    expect(await sharedTrip({ code: 'ffffffffffffffff' }, 'ip', d)).toEqual({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'This link was turned off or doesn’t exist.' } } });
  });

  it('rate limited per address; a database failure is a 502', async () => {
    expect((await sharedTrip({ code: CODE }, 'ip', deps({ allow: () => false }).d)).status).toBe(429);
    expect((await sharedTrip({ code: CODE }, 'ip', deps({ lookup: async () => Promise.reject(new Error('down')) }).d)).status).toBe(502);
  });

  it('signed links point at the public API address', () => {
    expect(publicLink('http://kong:8000/storage/v1/object/sign/trip-photos/a.jpg?token=t', 'https://api.example.com')).toBe(
      'https://api.example.com/storage/v1/object/sign/trip-photos/a.jpg?token=t',
    );
    expect(publicLink('http://kong:8000/x?token=t', null)).toBe('http://kong:8000/x?token=t');
  });
});
