import { describe, expect, it } from 'vitest';

import { analyticsConfig, analyticsEvent, batchBody, parseConsent } from '../../src/lib/analytics-core';

// A made-up project key, built at runtime so secret scanners don't flag it.
const KEY = `phc_${'test'.repeat(8)}`;
const yes = { consent: 'yes' as const, installId: 'a1b2c3d4-0000-4000-8000-000000000001', platform: 'android', appVersion: '1.0.0', now: new Date('2026-11-23T10:00:00Z') };

describe('opt-in usage analytics', () => {
  it('off unless a PostHog project key is set; EU cloud by default, https only', () => {
    expect(analyticsConfig(undefined, undefined)).toBeNull();
    expect(analyticsConfig('not-a-key', undefined)).toBeNull();
    expect(analyticsConfig(KEY, undefined)).toEqual({ apiKey: KEY, host: 'https://eu.i.posthog.com' });
    expect(analyticsConfig(KEY, 'https://eu.i.posthog.com/')).toEqual({ apiKey: KEY, host: 'https://eu.i.posthog.com' });
    expect(analyticsConfig(KEY, 'http://insecure.example')).toBeNull();
  });

  it('nothing at all without a yes', () => {
    for (const consent of [null, 'no'] as const) {
      expect(analyticsEvent({ screen: '/profile' }, { ...yes, consent })).toBeNull();
      expect(analyticsEvent({ feature: 'bill_saved' }, { ...yes, consent })).toBeNull();
    }
    expect(analyticsEvent({ screen: '/profile' }, { ...yes, installId: null })).toBeNull();
    expect(parseConsent('yes')).toBe('yes');
    expect(parseConsent('maybe')).toBeNull();
  });

  it('a screen is its route pattern only; anything with an id is dropped', () => {
    expect(analyticsEvent({ screen: '/trip/[id]/map' }, yes)).toEqual({
      event: '$screen',
      distinct_id: yes.installId,
      timestamp: '2026-11-23T10:00:00.000Z',
      properties: { $process_person_profile: false, $geoip_disable: true, platform: 'android', app_version: '1.0.0', $screen_name: '/trip/[id]/map' },
    });
    expect(analyticsEvent({ screen: '/trip/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed/map' }, yes)).toBeNull();
    expect(analyticsEvent({ screen: '/join/ab12cd34ef56' }, yes)).toBeNull();
    expect(analyticsEvent({ screen: 'https://example.com' }, yes)).toBeNull();
  });

  it('features only from the list, with a plain detail at most', () => {
    expect(analyticsEvent({ feature: 'bill_saved' }, yes)?.event).toBe('bill_saved');
    expect(analyticsEvent({ feature: 'feedback_sent', detail: 'with_photo' }, yes)?.properties.detail).toBe('with_photo');
    expect(analyticsEvent({ feature: 'feedback_sent', detail: 'Ana Costa' }, yes)?.properties).not.toHaveProperty('detail');
    expect(analyticsEvent({ feature: 'opened_lisbon_trip' }, yes)).toBeNull();
  });

  it('sent as one batch with the project key', () => {
    const e = analyticsEvent({ screen: '/profile' }, yes)!;
    expect(JSON.parse(batchBody({ apiKey: KEY, host: 'https://eu.i.posthog.com' }, [e]))).toEqual({ api_key: KEY, batch: [e] });
  });
});
