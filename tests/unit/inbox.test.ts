import { describe, expect, it } from 'vitest';

import { inboxAddress, inboxConfigured } from '../../src/lib/inbox';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz'; // 26 base32 characters, as made now
const OLD = 'a1b2c3d4'.repeat(3); // 24 hex, made before December 2026

describe('forwarding addresses', () => {
  it('the inbound address with "+token"', () => {
    expect(inboxAddress('abc123@inbound.postmarkapp.com', TOKEN)).toBe(`abc123+${TOKEN}@inbound.postmarkapp.com`);
    expect(inboxAddress(' trips@tripley.app ', TOKEN)).toBe(`trips+${TOKEN}@tripley.app`);
    expect(inboxAddress('abc123@inbound.postmarkapp.com', OLD)).toBe(`abc123+${OLD}@inbound.postmarkapp.com`);
  });

  it('nothing when not set up, or for a bad token', () => {
    expect(inboxAddress('', TOKEN)).toBeNull();
    expect(inboxAddress('abc+x@inbound.postmarkapp.com', TOKEN)).toBeNull();
    expect(inboxAddress('abc123@inbound.postmarkapp.com', 'nope')).toBeNull();
    // 32 hex was briefly issued and is too long for an address; upper case isn't a token.
    expect(inboxAddress('abc123@inbound.postmarkapp.com', 'a1b2c3d4'.repeat(4))).toBeNull();
    expect(inboxAddress('abc123@inbound.postmarkapp.com', TOKEN.toUpperCase())).toBeNull();
    expect(inboxConfigured('')).toBe(false);
    expect(inboxConfigured('abc123@inbound.postmarkapp.com')).toBe(true);
  });

  it('stays within email’s 64-character limit before the @, with Postmark’s 32-character address', () => {
    for (const token of [TOKEN, OLD]) {
      const local = inboxAddress('0123456789abcdef0123456789abcdef@inbound.postmarkapp.com', token)!.split('@')[0];
      expect(local.length).toBeLessThanOrEqual(64);
    }
  });
});
