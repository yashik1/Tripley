import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ View: 'View' }));
vi.mock('@/theme', () => ({ space: {}, useTheme: () => ({}) }));
vi.mock('@/components/Icon', () => ({ Icon: 'Icon' }));
vi.mock('@/components/ui', () => ({ Text: 'Text' }));

import { lastUpdatedLabel } from '../../src/components/OfflineNote';

describe('"last updated"', () => {
  const now = new Date(2026, 10, 24, 15, 0).getTime();
  it('a time today, else a day and time', () => {
    expect(lastUpdatedLabel(new Date(2026, 10, 24, 10, 42).getTime(), now)).toBe('10:42');
    expect(lastUpdatedLabel(new Date(2026, 10, 23, 9, 5).getTime(), now)).toMatch(/23.*09:05|09:05/);
    expect(lastUpdatedLabel(new Date(2026, 10, 23, 9, 5).getTime(), now)).not.toBe('09:05');
  });
});
