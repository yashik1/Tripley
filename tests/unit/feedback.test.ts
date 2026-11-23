import { describe, expect, it } from 'vitest';

import { feedbackMeta, feedbackPlatform, feedbackVersion, milestoneProgress, routePattern } from '../../src/lib/feedback';

describe('what goes with feedback', () => {
  it('the screen is a route pattern: ids, codes and route groups go', () => {
    expect(routePattern('/profile')).toBe('/profile');
    expect(routePattern('/trip/[id]/prepare')).toBe('/trip/[id]/prepare');
    expect(routePattern('/trip/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed/bill/new?x=1#top')).toBe('/trip/[id]/bill/new');
    expect(routePattern('/join/ab12cd34ef56')).toBe('/join/[id]');
    expect(routePattern('/(tabs)/home')).toBe('/home');
    expect(routePattern('/search/Porto%20caf%C3%A9')).toBe('/search/[id]');
    expect(routePattern('https://evil.example/x')).toBeNull();
    expect(routePattern(undefined)).toBeNull();
    expect(routePattern(`/${'a'.repeat(130)}`)).toBeNull();
  });

  it('only the app’s platforms and plain version numbers', () => {
    expect(feedbackPlatform('android')).toBe('android');
    expect(feedbackPlatform('web')).toBe('web');
    expect(feedbackPlatform('windows')).toBeNull();
    expect(feedbackVersion('1.0.0')).toBe('1.0.0');
    expect(feedbackVersion('1.0.0 <script>')).toBeNull();
    expect(feedbackVersion(undefined)).toBeNull();
  });

  it('the admin page shows where it came from in one line', () => {
    expect(feedbackMeta({ platform: 'android', app_version: '1.0.0', screen: '/trip/[id]/map' })).toBe('Android · 1.0.0 · /trip/[id]/map');
    expect(feedbackMeta({ platform: null, app_version: null, screen: null })).toBe('');
  });
});

describe('the payments milestone', () => {
  it('counts towards 50 groups on a real trip', () => {
    expect(milestoneProgress({ goal: 50, real_trips: 12 })).toEqual({ label: '12 of 50 groups on a real trip', percent: 24 });
    expect(milestoneProgress({ goal: 50, real_trips: 70 }).percent).toBe(100);
    expect(milestoneProgress({ goal: 0, real_trips: 5 })).toEqual({ label: '5 of 50 groups on a real trip', percent: 10 });
  });
});
