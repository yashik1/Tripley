import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { renameText, validate } = require('../../scripts/rename.cjs');
const brand = require('../../brand.json');

describe('renaming the app', () => {
  it('renames the name in wording only: not in identifiers, storage keys, paths or URLs', () => {
    const before = [
      'Welcome to Tripley! Tripley’s map.',
      "const TripleyPro = 1; const key = 'tripley.cache.v2';",
      'github.com/yashik1/Tripley and @Tripley and x.Tripley',
      '`Back to Tripley`',
    ].join('\n');
    const { text, count } = renameText(before, 'Tripley', 'Kawan');
    expect(count).toBe(3);
    expect(text).toBe(
      [
        'Welcome to Kawan! Kawan’s map.',
        "const TripleyPro = 1; const key = 'tripley.cache.v2';",
        'github.com/yashik1/Tripley and @Tripley and x.Tripley',
        '`Back to Kawan`',
      ].join('\n'),
    );
  });

  it('checks the new name, domain, package and scheme', () => {
    expect(validate({ name: 'Kawan', domain: 'joinkawan.com', pkg: 'com.joinkawan.app', scheme: 'kawan' })).toEqual([]);
    expect(validate({ name: 'kawan', domain: 'https://joinkawan.com', pkg: 'Com.Kawan', scheme: 'Ka wan' })).toHaveLength(4);
    expect(validate({ name: 'Kawan', domain: 'joinkawan.com', pkg: 'kawan', scheme: 'kawan' })).toHaveLength(1);
  });

  it('brand.json is valid as it stands', () => {
    expect(validate({ name: brand.name, domain: brand.domain, pkg: brand.androidPackage, scheme: brand.scheme })).toEqual([]);
    expect(brand.iosBundleId).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
  });
});
