import { describe, expect, it } from 'vitest';

import { inboxAddress, inboxConfigured } from '../../src/lib/inbox';

const TOKEN = 'a1b2c3d4'.repeat(3);

describe('forwarding addresses', () => {
  it('the inbound address with "+token"', () => {
    expect(inboxAddress('abc123@inbound.postmarkapp.com', TOKEN)).toBe(`abc123+${TOKEN}@inbound.postmarkapp.com`);
    expect(inboxAddress(' trips@tripley.app ', TOKEN)).toBe(`trips+${TOKEN}@tripley.app`);
  });

  it('nothing when not set up, or for a bad token', () => {
    expect(inboxAddress('', TOKEN)).toBeNull();
    expect(inboxAddress('abc+x@inbound.postmarkapp.com', TOKEN)).toBeNull();
    expect(inboxAddress('abc123@inbound.postmarkapp.com', 'nope')).toBeNull();
    expect(inboxConfigured('')).toBe(false);
    expect(inboxConfigured('abc123@inbound.postmarkapp.com')).toBe(true);
  });

  it('stays within email’s 64-character limit before the @', () => {
    const local = inboxAddress('0123456789abcdef0123456789abcdef@inbound.postmarkapp.com', TOKEN)!.split('@')[0];
    expect(local.length).toBeLessThanOrEqual(64);
  });
});
