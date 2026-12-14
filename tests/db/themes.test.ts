/**
 * Themes (migrations 20261203000000_themes, 20261224000000_night_map_look and
 * 20261225000000_light_by_default):
 * your appearance and colour on your profile, and a trip's theme (organizer
 * only; templates keep it).
 *
 * Run: npm run test:db   (needs the postgresql-16 server binaries)
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { as, createTrip, createUser, startDb } from './helpers';

let db: Client;
let ana: string, ben: string, stranger: string, trip: string;

beforeAll(async () => {
  db = await startDb('tripley_themes');
  ana = await createUser(db, 'Ana');
  ben = await createUser(db, 'Ben');
  stranger = await createUser(db, 'Stranger');
  trip = await createTrip(db, ana, [ben], 'Ski week');
});

afterAll(async () => {
  await db?.end();
});

describe('your appearance', () => {
  it('starts as Light and Lime', async () => {
    const r = await db.query('select appearance, palette from public.profiles where id = $1', [ana]);
    expect(r.rows[0]).toEqual({ appearance: 'light', palette: 'lime' });
  });

  it('accounts still on System move to Light; Dark stays, and deleted accounts are left alone', async () => {
    const onSystem = await createUser(db, 'Sys');
    const onDark = await createUser(db, 'Dee');
    const gone = await createUser(db, 'Gone');
    await db.query(`update public.profiles set appearance = 'system' where id = any($1)`, [[onSystem, gone]]);
    await db.query(`update public.profiles set appearance = 'dark' where id = $1`, [onDark]);
    await db.query('update public.profiles set deleted_at = now() where id = $1', [gone]);
    const sql = fs.readFileSync(path.resolve(__dirname, '../../supabase/migrations/20261225000000_light_by_default.sql'), 'utf8');
    await db.query(sql);
    const r = await db.query('select id, appearance from public.profiles where id = any($1)', [[onSystem, onDark, gone]]);
    const by = Object.fromEntries(r.rows.map((x: { id: string; appearance: string }) => [x.id, x.appearance]));
    expect(by).toEqual({ [onSystem]: 'light', [onDark]: 'dark', [gone]: 'system' });
  });

  it('System can still be chosen', async () => {
    await as(db, ben, (q) => q(`update public.profiles set appearance = 'system' where id = $1`, [ben]));
    expect((await db.query('select appearance from public.profiles where id = $1', [ben])).rows[0].appearance).toBe('system');
  });

  it('Sun and Lime can be chosen, and the earlier colours still can', async () => {
    await as(db, stranger, (q) => q(`update public.profiles set appearance = 'sun', palette = 'teal' where id = $1`, [stranger]));
    const r = await db.query('select appearance, palette from public.profiles where id = $1', [stranger]);
    expect(r.rows[0]).toEqual({ appearance: 'sun', palette: 'teal' });
  });

  it('you change your own; nobody else can', async () => {
    await as(db, ana, (q) => q(`update public.profiles set appearance = 'dark', palette = 'ocean' where id = $1`, [ana]));
    const byBen = await as(db, ben, (q) => q(`update public.profiles set palette = 'berry' where id = $1`, [ana]));
    expect(byBen.rowCount).toBe(0);
    const r = await db.query('select appearance, palette from public.profiles where id = $1', [ana]);
    expect(r.rows[0]).toEqual({ appearance: 'dark', palette: 'ocean' });
  });

  it('only known values', async () => {
    await expect(as(db, ana, (q) => q(`update public.profiles set appearance = 'neon' where id = $1`, [ana]))).rejects.toThrow(/check constraint/);
    await expect(as(db, ana, (q) => q(`update public.profiles set palette = 'rainbow' where id = $1`, [ana]))).rejects.toThrow(/check constraint/);
  });
});

describe('trip themes', () => {
  it('the organizer sets the theme; members and strangers can’t', async () => {
    await as(db, ana, (q) => q(`update public.trips set theme = 'ski' where id = $1`, [trip]));
    expect((await as(db, ben, (q) => q(`update public.trips set theme = 'beach' where id = $1`, [trip]))).rowCount).toBe(0);
    expect((await as(db, stranger, (q) => q(`update public.trips set theme = 'beach' where id = $1`, [trip]))).rowCount).toBe(0);
    expect((await as(db, ben, (q) => q('select theme from public.trips where id = $1', [trip]))).rows[0].theme).toBe('ski');
  });

  it('only known themes; no theme is fine', async () => {
    await expect(as(db, ana, (q) => q(`update public.trips set theme = 'space' where id = $1`, [trip]))).rejects.toThrow(/check constraint/);
    const created = await as(db, ben, (q) =>
      q(`insert into public.trips (name, base_currency, organizer_id, theme) values ('Beach days', 'EUR', $1, 'beach') returning theme`, [ben]),
    );
    expect(created.rows[0].theme).toBe('beach');
    const plain = await as(db, ben, (q) => q(`insert into public.trips (name, base_currency, organizer_id) values ('No theme', 'EUR', $1) returning theme`, [ben]));
    expect(plain.rows[0].theme).toBeNull();
  });

  it('a template keeps its trip’s theme', async () => {
    const template = (await as(db, ana, (q) => q(`select public.save_trip_as_template($1, 'Our ski week') as id`, [trip]))).rows[0].id;
    const next = (await as(db, ana, (q) => q(`select public.start_trip_from_template($1, 'Ski week again', current_date + 30) as id`, [template]))).rows[0].id;
    expect((await db.query('select theme from public.trips where id = $1', [next])).rows[0].theme).toBe('ski');
  });
});
