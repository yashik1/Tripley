import { describe, expect, it } from 'vitest';

import { intentUrl, SHARE_NETWORKS, shareLinkState, shareText } from '../../src/lib/share-links';

const URL_ = 'https://tripley.app/s/0123456789abcdef';
const TEXT = 'Our trip: Lisbon & friends';

describe('share buttons', () => {
  it('each network’s own share address, with the link (and text) encoded', () => {
    expect(intentUrl('whatsapp', URL_, TEXT)).toBe('https://wa.me/?text=Our%20trip%3A%20Lisbon%20%26%20friends%20https%3A%2F%2Ftripley.app%2Fs%2F0123456789abcdef');
    expect(intentUrl('x', URL_, TEXT)).toBe('https://x.com/intent/post?text=Our%20trip%3A%20Lisbon%20%26%20friends&url=https%3A%2F%2Ftripley.app%2Fs%2F0123456789abcdef');
    expect(intentUrl('facebook', URL_, TEXT)).toBe('https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Ftripley.app%2Fs%2F0123456789abcdef');
    expect(intentUrl('threads', URL_, TEXT)).toContain('https://www.threads.com/intent/post?text=');
    expect(intentUrl('linkedin', URL_, TEXT)).toBe('https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Ftripley.app%2Fs%2F0123456789abcdef');
    expect(intentUrl('telegram', URL_, TEXT)).toContain('https://t.me/share/url?url=https%3A%2F%2Ftripley.app');
    expect(intentUrl('email', URL_, TEXT)).toMatch(/^mailto:\?subject=Our%20trip/);
    // Instagram has its own button first; then Facebook, Threads, WhatsApp, X, Telegram and the rest.
    expect(SHARE_NETWORKS.map((n) => n.key)).toEqual(['facebook', 'threads', 'whatsapp', 'x', 'telegram', 'linkedin', 'email']);
  });

  it('nothing in the text can break out of its parameter', () => {
    const sneaky = intentUrl('x', URL_, 'a&url=https://evil.example#');
    expect(new URL(sneaky).searchParams.get('url')).toBe(URL_);
  });

  it('the line that goes with the link', () => {
    expect(shareText('Lisbon with friends', 'Lisbon, Portugal', true)).toBe('Our trip: Lisbon with friends');
    expect(shareText('Girls’ weekend', 'Porto, Portugal', false)).toBe('Our next trip: Girls’ weekend (Porto)');
    expect(shareText('Road trip', null, true)).toBe('Our trip: Road trip');
  });
});

describe('a public link’s state on the share screen', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  it('turned off, expired, or live (with an end date only for an older link)', () => {
    expect(shareLinkState({ revoked_at: '2026-12-01T00:00:00Z', expires_at: null }, now)).toEqual({ kind: 'off' });
    expect(shareLinkState({ revoked_at: null, expires_at: '2026-12-09T00:00:00Z' }, now)).toEqual({ kind: 'expired' });
    expect(shareLinkState({ revoked_at: null, expires_at: '2027-01-01T00:00:00Z' }, now)).toEqual({ kind: 'live', expiresAt: '2027-01-01T00:00:00Z' });
    expect(shareLinkState({ revoked_at: null, expires_at: null }, now)).toEqual({ kind: 'live', expiresAt: null });
    expect(shareLinkState({ revoked_at: null }, now)).toEqual({ kind: 'live', expiresAt: null });
  });
});
