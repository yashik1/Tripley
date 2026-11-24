/**
 * Stop types, cost and link; document categories and expiry
 * (migration 20261215000000_stop_kinds_doc_categories).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, trip: string;

const addStop = (who: string, cols: Record<string, unknown>) => {
  const all = { trip_id: trip, day: '2026-12-02', title: 'Tile museum', ...cols };
  const names = Object.keys(all);
  return as(db, who, (q) =>
    q(`insert into public.itinerary_items (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, Object.values(all)),
  ).then((r) => r.rows[0]);
};

beforeAll(async () => {
  db = await startDb('tripley_stop_kinds');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  trip = await createTrip(db, ana, [ben], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('plan stops', () => {
  it('a type, a cost and an https link', async () => {
    const stop = await addStop(ben, { kind: 'activity', cost_minor: 1250, cost_currency: 'EUR', url: 'https://www.museudoazulejo.gov.pt/en?visit=1' });
    expect([stop.kind, Number(stop.cost_minor), stop.cost_currency, stop.url]).toEqual(['activity', 1250, 'EUR', 'https://www.museudoazulejo.gov.pt/en?visit=1']);
    await as(db, ben, (q) => q(`update public.itinerary_items set kind = 'food', cost_minor = null, cost_currency = null, url = null where id = $1`, [stop.id]));
    const after = (await db.query('select kind, cost_minor, url from public.itinerary_items where id = $1', [stop.id])).rows[0];
    expect(after).toEqual({ kind: 'food', cost_minor: null, url: null });
  });

  it('everything stays optional; older stops have no type', async () => {
    const stop = await addStop(ana, {});
    expect([stop.kind, stop.cost_minor, stop.url]).toEqual([null, null, null]);
  });

  it('refuses an unknown type, a cost without a currency, and links that aren’t https', async () => {
    await expect(addStop(ana, { kind: 'party' })).rejects.toThrow(/check constraint/);
    await expect(addStop(ana, { cost_minor: 500 })).rejects.toThrow(/itinerary_cost_complete/);
    await expect(addStop(ana, { cost_minor: -1, cost_currency: 'EUR' })).rejects.toThrow(/check constraint/);
    for (const url of ['http://example.com', 'javascript:alert(1)', 'https://exa mple.com', 'file:///etc/passwd', `https://example.com/${'a'.repeat(500)}`]) {
      await expect(addStop(ana, { url })).rejects.toThrow(/check constraint/);
    }
  });

  it('a booking added to the plan gives the stop its type', async () => {
    const add = async (kind: string) => {
      const booking = (await as(db, ana, (q) => q(`insert into public.trip_bookings (trip_id, kind, title, start_day) values ($1, $2, $3, '2026-12-03') returning id`, [trip, kind, `A ${kind}`]))).rows[0].id;
      const item = (await as(db, ana, (q) => q('select public.add_booking_to_plan($1) as id', [booking]))).rows[0].id;
      return (await db.query('select kind from public.itinerary_items where id = $1', [item])).rows[0].kind;
    };
    expect(await add('train')).toBe('transport');
    expect(await add('stay')).toBe('stay');
    expect(await add('ticket')).toBe('event');
    expect(await add('other')).toBeNull();
  });
});

describe('documents', () => {
  let doc: string;
  const path = () => `${trip}/passport-${Math.random().toString(36).slice(2, 10)}.pdf`;
  const upload = async (who: string, cols: Record<string, unknown> = {}) => {
    const p = path();
    await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('trip-docs', $1, $2, $3)`, [p, who, JSON.stringify({ mimetype: 'application/pdf', size: 2048 })]);
    const all = { trip_id: trip, name: 'Passport', path: p, mime: 'application/pdf', size_bytes: 2048, ...cols };
    const names = Object.keys(all);
    return as(db, who, (q) =>
      q(`insert into public.trip_documents (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, Object.values(all)),
    ).then((r) => r.rows[0]);
  };

  it('a category and an expiry date, set by whoever added it', async () => {
    const d = await upload(ana, { category: 'id', expires_on: '2027-03-10', private: true });
    doc = d.id;
    expect([d.category, d.expires_on.toISOString().slice(0, 10), d.private]).toEqual(['id', '2027-03-10', true]);
    await as(db, ana, (q) => q(`update public.trip_documents set category = 'visa', expires_on = '2028-01-01' where id = $1`, [doc]));
    expect((await db.query('select category from public.trip_documents where id = $1', [doc])).rows[0].category).toBe('visa');
  });

  it('“other” when not chosen; unknown categories are refused', async () => {
    expect((await upload(ben)).category).toBe('other');
    await expect(upload(ben, { category: 'diary' })).rejects.toThrow(/check constraint/);
  });

  it('nobody else can change it', async () => {
    const r = await as(db, ben, (q) => q(`update public.trip_documents set expires_on = '2030-01-01' where id = $1`, [doc]));
    expect(r.rowCount).toBe(0);
  });
});
