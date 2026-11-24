import { describe, expect, it } from 'vitest';

import { DOCUMENT_CATEGORIES, documentCategoryInfo, expiryNote } from '../../src/lib/documents';
import { normalizeStopUrl, stopKindInfo, STOP_KINDS } from '../../src/lib/itinerary';

describe('stop links', () => {
  it('adds https:// and keeps only https', () => {
    expect(normalizeStopUrl('example.com/tickets')).toBe('https://example.com/tickets');
    expect(normalizeStopUrl('  https://www.museu.pt/en?x=1#hours ')).toBe('https://www.museu.pt/en?x=1#hours');
    expect(normalizeStopUrl('http://plain.example.org')).toBe('https://plain.example.org/');
    expect(normalizeStopUrl('')).toBeNull();
    expect(normalizeStopUrl('   ')).toBeNull();
  });

  it('refuses what isn’t a web link', () => {
    expect(normalizeStopUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeStopUrl('file:///etc/passwd')).toBeUndefined();
    expect(normalizeStopUrl('ftp://example.com')).toBeUndefined();
    expect(normalizeStopUrl('not a link')).toBeUndefined();
    expect(normalizeStopUrl('localhost:8080')).toBeUndefined();
    expect(normalizeStopUrl('https://user:pass@example.com')).toBeUndefined();
    expect(normalizeStopUrl(`example.com/${'a'.repeat(600)}`)).toBeUndefined();
  });

  it('matches what the database accepts', () => {
    // The same pattern as the check in 20261215000000_stop_kinds_doc_categories.sql.
    const db = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]+)?([/?#]\S*)?$/;
    for (const s of ['example.com', 'https://a.b/c d', 'www.x.io/path?q=1', 'http://x.org:8443/a']) {
      const u = normalizeStopUrl(s);
      if (u) expect(db.test(u)).toBe(true);
    }
  });
});

describe('stop types', () => {
  it('each type has a label and an emoji; unknown or none has nothing', () => {
    expect(STOP_KINDS.map((k) => k.value)).toEqual(['transport', 'stay', 'activity', 'food', 'event', 'free_time', 'note']);
    expect(stopKindInfo('food')?.emoji).toBe('🍽️');
    expect(stopKindInfo(null)).toBeNull();
    expect(stopKindInfo(undefined)).toBeNull();
  });
});

describe('document categories and expiry', () => {
  it('ID, visa and health start private', () => {
    expect(DOCUMENT_CATEGORIES.filter((c) => c.privateByDefault).map((c) => c.value)).toEqual(['id', 'visa', 'health']);
    expect(documentCategoryInfo(undefined).value).toBe('other');
    expect(documentCategoryInfo('nonsense').value).toBe('other');
  });

  it('says how soon it runs out', () => {
    const today = '2026-11-24';
    expect(expiryNote(null, today)).toBeNull();
    expect(expiryNote('2026-11-20', today)?.tone).toBe('danger');
    expect(expiryNote('2026-11-20', today)?.text).toMatch(/^Expired /);
    expect(expiryNote('2026-11-24', today)).toEqual({ text: 'Expires today', tone: 'danger' });
    expect(expiryNote('2026-11-25', today)).toEqual({ text: 'Expires in 1 day', tone: 'warning' });
    expect(expiryNote('2026-12-24', today)).toEqual({ text: 'Expires in 30 days', tone: 'warning' });
    expect(expiryNote('2027-06-01', today)?.tone).toBe('muted');
  });

  it('warns when it runs out before the trip ends', () => {
    const note = expiryNote('2027-03-10', '2026-11-24', '2027-03-15');
    expect(note?.tone).toBe('danger');
    expect(note?.text).toMatch(/before the trip ends$/);
    expect(expiryNote('2027-03-20', '2026-11-24', '2027-03-15')?.tone).toBe('muted');
  });
});
