/**
 * The in-app background-location disclosure (Google Play's "prominent
 * disclosure") says what Play requires, and matches the declaration doc.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { BACKGROUND_LOCATION_DISCLOSURE, BACKGROUND_LOCATION_TITLE } from '../../src/location/disclosure';

describe('background location disclosure', () => {
  it('names the data, what it is for, and that it runs while the app is closed', () => {
    expect(BACKGROUND_LOCATION_DISCLOSURE).toContain('collects your location');
    expect(BACKGROUND_LOCATION_DISCLOSURE).toContain('even when the app is closed or not in use');
    expect(BACKGROUND_LOCATION_DISCLOSURE).toMatch(/friends on your trips/);
    expect(BACKGROUND_LOCATION_DISCLOSURE).toMatch(/pause or stop sharing/);
  });

  it('matches the text in the Play declaration doc', () => {
    const doc = readFileSync('docs/PLAY_BACKGROUND_LOCATION.md', 'utf8').replace(/\n> /g, ' ').replace(/\s+/g, ' ');
    expect(doc).toContain(BACKGROUND_LOCATION_TITLE);
    expect(doc).toContain(BACKGROUND_LOCATION_DISCLOSURE);
  });
});
