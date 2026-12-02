import { describe, expect, it } from 'vitest';

import { sharedPhoto, sharedTrip, type SharedTripDeps } from '../../supabase/functions/_shared/shared-trip.ts';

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
  const read: string[] = [];
  const d: SharedTripDeps = {
    lookup: async (code) => {
      looked.push(code);
      return code === CODE ? ROW : null;
    },
    download: async (path) => {
      read.push(path);
      return { bytes: new Uint8Array([1, 2, 3]), type: 'image/jpeg' };
    },
    allow: () => true,
    ...over,
  };
  return { d, looked, read };
}

describe('the shared-trip function', () => {
  it('a live link: what was chosen, and how many photos, never their storage paths or links', async () => {
    const { d, read } = deps();
    const answer = await sharedTrip({ code: CODE.toUpperCase() }, '1.2.3.4', d);
    expect(answer.status).toBe(200);
    const trip = (answer.body as { trip: Record<string, unknown> }).trip;
    expect(trip).toMatchObject({ code: CODE, name: 'Lisbon with friends', days: 5, stops: 3, plan: ROW.plan, photos: 2 });
    expect(read).toEqual([]);
    expect(JSON.stringify(trip)).not.toContain('trip/a.jpg');
    expect(JSON.stringify(trip)).not.toContain('token=');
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

});

describe('a shared photo', () => {
  it('photo n of a live link, read from the private bucket each time', async () => {
    const { d, read, looked } = deps();
    const answer = await sharedPhoto({ code: CODE, photo: 1 }, 'ip', d);
    expect(answer).toMatchObject({ status: 200, photo: { type: 'image/jpeg' } });
    expect(read).toEqual(['trip/b.jpg']);
    expect(looked).toEqual([CODE]);
  });

  it('a link that’s turned off or expired serves no photos (the database says so on every request)', async () => {
    const off = deps({ lookup: async () => null });
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', off.d)).status).toBe(404);
    expect(off.read).toEqual([]);
  });

  it('only the chosen photos, by number: nothing else can be named', async () => {
    const { d, read } = deps();
    expect((await sharedPhoto({ code: CODE, photo: 2 }, 'ip', d)).status).toBe(404);
    expect((await sharedPhoto({ code: CODE, photo: 12 }, 'ip', d)).status).toBe(400);
    expect((await sharedPhoto({ code: CODE, photo: -1 }, 'ip', d)).status).toBe(400);
    expect((await sharedPhoto({ code: CODE, photo: 'trip/a.jpg' }, 'ip', d)).status).toBe(400);
    expect((await sharedPhoto({ code: CODE, photo: 0.5 }, 'ip', d)).status).toBe(400);
    expect(read).toEqual([]);
  });

  it('only images; a missing file is a 404 and a storage failure a 502', async () => {
    const html = deps({ download: async () => ({ bytes: new Uint8Array([60]), type: 'text/html' }) });
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', html.d)).status).toBe(404);
    const svg = deps({ download: async () => ({ bytes: new Uint8Array([60]), type: 'image/svg+xml' }) });
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', svg.d)).status).toBe(404);
    const missing = deps({ download: async () => null });
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', missing.d)).status).toBe(404);
    const broken = deps({ download: async () => Promise.reject(new Error('down')) });
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', broken.d)).status).toBe(502);
  });

  it('rate limited like the page', async () => {
    expect((await sharedPhoto({ code: CODE, photo: 0 }, 'ip', deps({ allow: () => false }).d)).status).toBe(429);
  });
});
