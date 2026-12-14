/**
 * The trip's sections as a sidebar on wide screens (a desktop browser):
 * switch trips at the top, then every section of the trip, then the bell.
 * Phones keep the tab bar at the bottom.
 */
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { useNotifications, useTrips } from '@/lib/queries';
import { paperOf } from '@/lib/postcard-colours';
import { isArchived } from '@/lib/trip-status';
import { useTripData } from '@/lib/trip-hooks';
import { radius, space, useTheme } from '@/theme';

export const SIDEBAR_MIN_WIDTH = 1024;

/** Sections outside the tabs, opened as pages. */
const MORE: { path: string; label: string; icon: IconName; testID: string }[] = [
  { path: 'bookings', label: 'Bookings', icon: 'ticket', testID: 'side-bookings' },
  { path: 'prepare', label: 'Get ready', icon: 'checklist', testID: 'side-prepare' },
  { path: 'fun', label: 'Trip Fun', icon: 'sparkles', testID: 'side-fun' },
  { path: 'memories', label: 'Memories', icon: 'photo', testID: 'side-memories' },
  { path: 'safety', label: 'Safety', icon: 'shield', testID: 'side-safety' },
  { path: 'settings', label: 'Settings', icon: 'settings', testID: 'side-settings' },
];

export function TripSidebar({ state, descriptors, emitter, navigateToTab, tripId }: BottomTabBarProps & { tripId: string }) {
  const t = useTheme();
  const { trip } = useTripData(tripId);
  const trips = useTrips();
  const notifications = useNotifications();
  const [switching, setSwitching] = useState(false);
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;
  const others = (trips.data ?? []).filter((x) => x.id !== tripId && !isArchived(x)).slice(0, 12);

  return (
    <View style={{ width: 264, backgroundColor: t.surface, borderRightWidth: 1, borderRightColor: paperOf(t).line }} testID="trip-sidebar">
      <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 22, gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch trip"
          onPress={() => setSwitching(!switching)}
          testID="side-switch"
          style={{ paddingVertical: space.sm, paddingHorizontal: space.md, marginBottom: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: t.border }}>
          <Text variant="caption" muted>Trip</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
              {trip?.name ?? '…'}
            </Text>
            <Icon name="chevron" size={16} color={t.textFaint} />
          </View>
        </Pressable>
        {switching ? (
          <View style={{ marginBottom: space.sm, gap: 2 }} testID="side-trips">
            {others.map((x) => (
              <SideItem key={x.id} label={x.name} icon={<Icon name="trip" size={18} color={t.textMuted} />} onPress={() => router.replace(`/trip/${x.id}/overview`)} />
            ))}
            <SideItem label="All my trips" icon={<Icon name="home" size={18} color={t.textMuted} />} onPress={() => router.dismissTo('/')} testID="side-all-trips" />
          </View>
        ) : null}

        {state.routes
          .filter((r) => r.name !== 'balances')
          .map((route) => {
            const index = state.routes.findIndex((r) => r.key === route.key);
            const focused = state.index === index || (route.name === 'bills' && state.routes[state.index]?.name === 'balances');
            const options = descriptors[route.key].options;
            const color = focused ? t.primary : t.textMuted;
            return (
              <SideItem
                key={route.key}
                label={String(options.title ?? route.name)}
                icon={options.tabBarIcon ? options.tabBarIcon({ focused, color, size: 20 }) : <Icon name={SIDE_ICONS[route.name] ?? 'chevron'} size={20} color={color} />}
                active={focused}
                testID={`side-${route.name}`}
                onPress={() => {
                  // As the tab bar does: tell the screen, then switch unless it's already open.
                  const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) navigateToTab(route.key);
                }}
              />
            );
          })}

        <View style={{ height: 1, backgroundColor: t.border, marginVertical: space.sm }} />
        {MORE.map((m) => (
          <SideItem key={m.path} label={m.label} icon={<Icon name={m.icon} size={20} color={t.textMuted} />} onPress={() => router.push(`/trip/${tripId}/${m.path}`)} testID={m.testID} />
        ))}
        <View style={{ height: 1, backgroundColor: t.border, marginVertical: space.sm }} />
        <SideItem
          label="Notifications"
          icon={<Icon name="bell" size={20} color={t.textMuted} />}
          onPress={() => router.push('/notifications')}
          badge={unread}
          testID="side-notifications"
        />
      </ScrollView>
    </View>
  );
}

/** Icons for the sections that have no tab icon on phones. */
const SIDE_ICONS: Record<string, IconName> = { ideas: 'idea', polls: 'poll', people: 'people' };

type SideItemProps = { label: string; icon: React.ReactNode; active?: boolean; onPress: () => void; testID?: string; badge?: number };

/** One row of the sidebar. */
function SideItem({ label, icon, active, onPress, testID, badge }: SideItemProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      testID={testID}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingVertical: 11,
        paddingHorizontal: space.md,
        borderRadius: radius.lg,
        backgroundColor: active ? t.primarySoft : hovered || pressed ? t.surfaceAlt : 'transparent',
      })}>
      {icon}
      <Text style={{ flex: 1, fontWeight: active ? '700' : '500' }} color={active ? t.primary : t.text}>
        {label}
      </Text>
      {badge ? (
        <View style={{ minWidth: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: t.primary, alignItems: 'center' }}>
          <Text variant="caption" color={t.primaryText} style={{ fontWeight: '700' }}>
            {badge > 99 ? '99+' : String(badge)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
