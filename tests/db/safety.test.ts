/**
 * The safety card and check-ins (migration 20261219000000_safety).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, cleo: string, outsider: string, trip: string;

const saveCard = (who: string, cols: Record<string, unknown>) => {
  const all = { trip_id: trip, ...cols };
  const names = Object.keys(all);
  return as(db, who, (q) => q(`insert into public.trip_safety (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(all)));
};
const cardsSeenBy = async (who: string) =>
  (await as(db, who, (q) => q('select user_id from public.trip_safety where trip_id = $1 order by user_id', [trip]))).rows.map((r) => r.user_id);

beforeAll(async () => {
  db = await startDb('tripley_safety');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  cleo = await createUser(db, 'Cleo');
  outsider = await createUser(db, 'Otto');
  trip = await createTrip(db, ana, [ben, cleo], 'Lisbon');
});

afterAll(async () => {
  await db?.end();
});

describe('the safety card', () => {
  it('private unless shared; nobody else can change it', async () => {
    await saveCard(ana, { contact_name: 'Rui', contact_phone: '+351 912 345 678', insurer: 'SafeTrip', policy_number: 'ST-1', medical_notes: 'Penicillin allergy' });
    await saveCard(ben, { contact_name: 'Mum', contact_phone: '+44 20 7946 0000', shared: true });
    expect(await cardsSeenBy(cleo)).toEqual([ben]);
    expect((await cardsSeenBy(ana)).sort()).toEqual([ana, ben].sort());
    expect(await cardsSeenBy(outsider)).toEqual([]);
    expect((await as(db, ben, (q) => q(`update public.trip_safety set medical_notes = 'x' where user_id = $1`, [ana]))).rowCount).toBe(0);
    expect((await as(db, ana, (q) => q(`update public.trip_safety set shared = true where user_id = $1`, [ana]))).rowCount).toBe(1);
    expect(await cardsSeenBy(cleo)).toHaveLength(2);
  });

  it('only for yourself, on trips you’re on, with phone numbers that look like phone numbers', async () => {
    await expect(saveCard(cleo, { user_id: ana, contact_name: 'Sneaky' })).rejects.toThrow(/permission denied/);
    await expect(saveCard(outsider, { contact_name: 'Otto’s mum' })).rejects.toThrow(/row-level security|foreign key/);
    await expect(saveCard(cleo, { contact_phone: 'call me maybe' })).rejects.toThrow(/check constraint/);
  });
});

describe('check-ins', () => {
  let req: string;

  it('“Everyone OK?” tells everyone else; asking counts as your own “safe”', async () => {
    req = (await as(db, ben, (q) => q(`select public.request_checkin($1, 'Back at the hotel?') as id`, [trip]))).rows[0].id;
    const told = (await db.query(`select user_id, body from public.notifications where kind = 'checkin_request' and trip_id = $1 order by user_id`, [trip])).rows;
    expect(told.map((r) => r.user_id).sort()).toEqual([ana, cleo].sort());
    expect(told[0].body).toMatch(/Ben asks: everyone OK\? Tap to check in\. "Back at the hotel\?"/);
    const answers = (await db.query('select user_id, status from public.trip_checkins where request_id = $1', [req])).rows;
    expect(answers).toEqual([{ user_id: ben, status: 'safe' }]);
  });

  it('one open request at a time; asking again returns it', async () => {
    const again = (await as(db, cleo, (q) => q('select public.request_checkin($1) as id', [trip]))).rows[0].id;
    expect(again).toBe(req);
  });

  it('“I need help” tells everyone at once; answers can change; everyone on the trip sees them', async () => {
    await as(db, cleo, (q) => q(`select public.answer_checkin($1, 'need_help', 'Lost my phone, at Rossio')`, [req]));
    const help = (await db.query(`select user_id, body from public.notifications where kind = 'checkin_help' and trip_id = $1`, [trip])).rows;
    expect(help.map((r) => r.user_id).sort()).toEqual([ana, ben].sort());
    expect(help[0].body).toBe('Cleo needs help: Lost my phone, at Rossio');
    await as(db, cleo, (q) => q(`select public.answer_checkin($1, 'safe', null)`, [req]));
    const seen = (await as(db, ana, (q) => q('select user_id, status from public.trip_checkins where request_id = $1 order by user_id', [req]))).rows;
    expect(seen.find((r) => r.user_id === cleo)?.status).toBe('safe');
    expect((await as(db, outsider, (q) => q('select * from public.trip_checkins where request_id = $1', [req]))).rowCount).toBe(0);
  });

  it('only people on the trip; nothing written directly; closed after 24 hours', async () => {
    await expect(as(db, outsider, (q) => q(`select public.answer_checkin($1, 'safe')`, [req]))).rejects.toThrow(/not found/);
    await expect(as(db, ana, (q) => q(`select public.answer_checkin($1, 'fine')`, [req]))).rejects.toThrow(/Answer/);
    await expect(as(db, ana, (q) => q(`insert into public.trip_checkins (request_id, trip_id, user_id, status) values ($1, $2, $3, 'safe')`, [req, trip, ana]))).rejects.toThrow(/permission denied/);
    await db.query(`update public.checkin_requests set closes_at = now() - interval '1 minute' where id = $1`, [req]);
    await expect(as(db, ana, (q) => q(`select public.answer_checkin($1, 'safe')`, [req]))).rejects.toThrow(/closed/);
  });

  it('one new request per person every 10 minutes', async () => {
    await expect(as(db, ben, (q) => q('select public.request_checkin($1)', [trip]))).rejects.toThrow(/a moment ago/);
    const fresh = (await as(db, ana, (q) => q('select public.request_checkin($1) as id', [trip]))).rows[0].id;
    expect(fresh).not.toBe(req);
  });
});
