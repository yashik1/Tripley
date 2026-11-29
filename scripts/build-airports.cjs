#!/usr/bin/env node
/**
 * Builds public/airports.json: the airports with scheduled flights and an
 * IATA code (large and medium), for the weather at a flight's airports.
 *
 * Data: OurAirports (https://ourairports.com/data/, public domain), as
 * packaged in the npm package ourairports-data-js (MIT). It isn't a
 * dependency (it would pull in an older TypeScript); fetch it when updating:
 *
 *   npm pack ourairports-data-js@1.0.3 && tar -xzf ourairports-data-js-1.0.3.tgz
 *   node scripts/build-airports.cjs package/dist/data
 *
 * Each airport is [IATA code, name, city, latitude, longitude, "L" or "M"].
 */
const fs = require('fs');
const path = require('path');

const dir = path.resolve(process.argv[2] || '');
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const byId = (rows) => new Map(rows.map((r) => [r.id, r]));

const basic = read('basic_info');
const coords = byId(read('coordinates'));
const region = byId(read('region'));
const refs = byId(read('references'));

const round = (n) => Math.round(n * 10_000) / 10_000;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

const seen = new Set();
const airports = [];
for (const a of basic) {
  if (a.type !== 'large_airport' && a.type !== 'medium_airport') continue;
  if (!/^[A-Z]{3}$/.test(a.iata_code || '')) continue;
  if (refs.get(a.id)?.scheduled_service !== 'yes') continue;
  const c = coords.get(a.id);
  if (!c || !Number.isFinite(c.latitude_deg) || !Number.isFinite(c.longitude_deg)) continue;
  if (seen.has(a.iata_code)) continue;
  seen.add(a.iata_code);
  airports.push([a.iata_code, clean(a.name), clean(region.get(a.id)?.municipality), round(c.latitude_deg), round(c.longitude_deg), a.type === 'large_airport' ? 'L' : 'M']);
}
airports.sort((x, y) => (x[0] < y[0] ? -1 : 1));

const out = path.resolve(__dirname, '../public/airports.json');
fs.writeFileSync(out, JSON.stringify(airports));
console.log(`${airports.length} airports → ${path.relative(process.cwd(), out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
