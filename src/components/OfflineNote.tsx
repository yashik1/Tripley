/**
 * "Offline · last updated 10:42": shown while the device has no connection,
 * so it's clear the page shows the copy saved on this device and that
 * changes wait to sync.
 */
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { View } from 'react-native';

import { space, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Text } from './ui';

const subscribe = (fn: () => void) => onlineManager.subscribe(fn);
const getOnline = () => onlineManager.isOnline();

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, getOnline, getOnline);
}

/** When the saved copy is from: a time today, else a day and time. */
export function lastUpdatedLabel(updatedAt: number, now: number = Date.now()): string {
  const d = new Date(updatedAt);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? time : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`;
}

export function OfflineNote({ updatedAt }: { updatedAt?: number }) {
  const t = useTheme();
  const online = useOnline();
  if (online) return null;
  return (
    <View
      testID="offline-note"
      accessibilityRole="alert"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingVertical: 6, backgroundColor: t.warningSoft }}>
      <Icon name="cloudOff" size={16} color={t.text} />
      <Text variant="caption" style={{ flex: 1 }}>
        {updatedAt ? `Offline · last updated ${lastUpdatedLabel(updatedAt)}. Changes are saved here and sync when you're back online.` : "Offline · changes are saved here and sync when you're back online."}
      </Text>
    </View>
  );
}
