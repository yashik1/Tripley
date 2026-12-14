import { Tabs } from 'expo-router/tabs';
import { Platform, useWindowDimensions } from 'react-native';

import { Icon } from '@/components/Icon';
import { FONT } from '@/fonts';
import { SIDEBAR_MIN_WIDTH, TripSidebar } from '@/components/TripSidebar';
import { paperOf } from '@/lib/postcard-colours';
import { useTripId } from '@/lib/trip-context';
import { useTheme } from '@/theme';

export default function TripTabs() {
  const t = useTheme();
  const paper = paperOf(t);
  const id = useTripId();
  // A desktop browser gets every section in a sidebar; phones keep the tab bar.
  const { width } = useWindowDimensions();
  const wide = Platform.OS === 'web' && width >= SIDEBAR_MIN_WIDTH;
  // On a wide screen the bucket list, polls and people get their own place in the sidebar.
  const shownWhenWide = wide ? {} : { tabBarButton: () => null, tabBarItemStyle: { display: 'none' as const } };
  return (
    <Tabs
      tabBar={wide ? (props) => <TripSidebar {...props} tripId={id} /> : undefined}
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textMuted,
        tabBarStyle: { backgroundColor: t.surface, borderTopColor: paper.line, borderTopWidth: 1, height: 72, paddingTop: 9, paddingBottom: Platform.OS === 'ios' ? 20 : 9, elevation: 0 },
        tabBarLabelStyle: { fontFamily: FONT.sans, fontWeight: '600', fontSize: 11, letterSpacing: 0.1 },
        sceneStyle: { backgroundColor: paper.bg },
      }}>
      <Tabs.Screen name="overview" options={{ title: 'Overview', tabBarIcon: ({ color }) => <Icon name="home" color={color as string} size={22} /> }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan', tabBarIcon: ({ color }) => <Icon name="calendar" color={color as string} size={22} /> }} />
      <Tabs.Screen name="map" options={{ title: 'Map', tabBarIcon: ({ color }) => <Icon name="map" color={color as string} size={22} /> }} />
      <Tabs.Screen name="feed" options={{ title: 'Feed', tabBarIcon: ({ color }) => <Icon name="feed" color={color as string} size={22} /> }} />
      <Tabs.Screen name="bills" options={{ title: 'Money', tabBarIcon: ({ color }) => <Icon name="wallet" color={color as string} size={22} /> }} />
      {/* Reached from the overview (people) and Money (Bills | Balances), so no tab of their own. */}
      <Tabs.Screen name="ideas" options={{ title: 'Bucket list', ...shownWhenWide }} />
      <Tabs.Screen name="polls" options={{ title: 'Polls', ...shownWhenWide }} />
      <Tabs.Screen name="people" options={{ title: 'People', ...shownWhenWide }} />
      <Tabs.Screen name="balances" options={{ title: 'Balances', tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    </Tabs>
  );
}
