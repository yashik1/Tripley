import { Link, router, useLocalSearchParams } from 'expo-router';
import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FONT } from '@/fonts';
import { hasAuth } from '@/lib/auth-methods';
import { useAuth } from '@/providers/AuthProvider';
import { daylightScheme } from '@/lib/sun';
import { buildTheme, radius, space, tints, useTheme, useThemePrefs } from '@/theme';
import { Brand } from './AuthLayout';
import { Icon, type IconName } from './Icon';
import { LegalLinks } from './Legal';
import { MapArt, useNow } from './TripHero';
import { Banner, Button, Glass, Row, Stack, Text } from './ui';

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  { icon: 'location', title: 'Your crew, on the map', body: 'See friends while the trip is on. Sharing is always optional and you can pause it whenever you like.' },
  { icon: 'pin', title: 'Arrival alerts and pins', body: 'Pin hotels and meeting points, then get an arrival alert when your friends reach them.' },
  { icon: 'navigate', title: 'Find a lost friend', body: 'A simple direction arrow helps you reconnect in busy streets, markets and festivals.' },
  { icon: 'bills', title: 'Split bills item by item', body: 'Share each item fairly, including tax, tips, discounts and different currencies.' },
  { icon: 'balances', title: 'Settle up in a tap', body: 'See who owes what and keep payments clear without awkward group chats.' },
  { icon: 'wallet', title: 'Cash kitty', body: 'Pool money for taxis, snacks and little adventures. Tripley keeps the tally.' },
  { icon: 'refresh', title: 'Travel in any currency', body: 'Save bills in local currency with the exchange rate locked on the day.' },
  { icon: 'cloudOff', title: 'Works offline', body: 'Keep plans and add expenses when the signal disappears. Sync when you reconnect.' },
  { icon: 'link', title: 'Bring everyone along', body: 'Invite friends with a link or QR code. Joining is quick, even in a browser.' },
];

const DESTINATIONS = [
  { name: 'Lisbon', note: 'Colourful streets & late nights', image: 'https://images.unsplash.com/photo-1555881400-74d7aca5b8e5?w=900&q=85' },
  { name: 'Kyoto', note: 'Quiet mornings & hidden lanes', image: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=900&q=85' },
  { name: 'Amalfi Coast', note: 'Sea air & spontaneous stops', image: 'https://images.unsplash.com/photo-1533587851505-d119e13fa0d7?w=900&q=85' },
];

const STEPS = [
  { title: 'Dream it up', body: 'Start with a place, a date or just a group chat full of ideas.' },
  { title: 'Make the call together', body: 'Compare ideas, vote on plans and get everyone on the same page.' },
  { title: 'Go make it happen', body: 'Keep the map, itinerary, bookings and shared expenses together.' },
];

function Section({ children, alt }: { children: ReactNode; alt?: boolean }) {
  const t = useTheme();
  return <View style={{ backgroundColor: alt ? t.surface : t.bg, paddingVertical: 54, paddingHorizontal: space.lg }}><View style={styles.container}>{children}</View></View>;
}

/** A small label above a heading, in the mono face. */
function Eyebrow({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text variant="caption" color={t.primary} style={{ fontFamily: FONT.mono, fontWeight: '600', fontSize: 12, letterSpacing: 1 }}>{children}</Text>;
}

export function Landing() {
  const t = useTheme();
  const { session } = useAuth();
  const { deleted } = useLocalSearchParams<{ deleted?: string }>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const cols = width >= 900 ? 3 : width >= 600 ? 2 : 1;
  const signedIn = !!session;
  const accounts = hasAuth('password');
  const signUp = () => router.push(accounts ? '/sign-up' : '/sign-in');
  const logIn = () => router.push('/sign-in');
  const myTrips = () => router.dismissTo('/');
  const now = useNow();
  const { palette } = useThemePrefs();
  // The panel over the map is lit like the map: light by day, dark at night.
  const mapTheme = buildTheme(daylightScheme(now, null), palette);
  const headline = { fontFamily: FONT.sans, fontSize: wide ? 58 : 42, lineHeight: wide ? 62 : 47, fontWeight: '600', letterSpacing: -2 } as const;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView ref={scroll} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ paddingHorizontal: space.lg, paddingVertical: 14, backgroundColor: t.bg }}>
          <Row style={[styles.container, { justifyContent: 'space-between', alignItems: 'center' }]}>
            <Brand onPress={() => scroll.current?.scrollTo({ y: 0, animated: true })} />
            {signedIn ? <Button title="My trips" icon="trip" small onPress={myTrips} testID="nav-trips" /> : <Row gap={space.sm}><Button title="Log in" kind="secondary" small onPress={logIn} testID="nav-login" />{accounts ? <Button title="Join Tripley" small onPress={signUp} testID="nav-signup" /> : null}</Row>}
          </Row>
        </View>

        {deleted === '1' && !signedIn ? <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg }}><View style={styles.container} testID="account-deleted"><Banner tone="success" title="Your account was deleted" icon="check">Your sign-in details, posts and photos are gone. Thanks for travelling with Tripley.</Banner></View></View> : null}

        <Section>
          <View style={[styles.hero, { flexDirection: wide ? 'row' : 'column', backgroundColor: t.surface, borderColor: t.border }]}>
            {/* Side by side on wide screens; stacked on phones, where the text takes the height it needs. */}
            <View style={[{ flexShrink: 0, padding: wide ? 38 : 25, justifyContent: 'center', gap: 18 }, wide && { flex: 1 }]}>
              <Eyebrow>THE GROUP TRAVEL PLAYBOOK</Eyebrow>
              <Text style={[headline, { color: t.text }]}>Good trips are better <Text style={[headline, { color: t.primary }]}>together.</Text></Text>
              <Text muted style={{ fontSize: 17, lineHeight: 26 }}>From the first “where should we go?” to the last shared photo. Make the plan, bring your people and get out there.</Text>
              <Row gap={space.sm} style={{ flexWrap: 'wrap', marginTop: 4 }}>
                {signedIn ? <><Button title="Explore my trips" onPress={myTrips} testID="hero-trips" /><Button title="Start a trip" kind="secondary" onPress={() => router.push('/trips/new')} /></> : <><Button title={accounts ? 'Start exploring — it’s free' : 'Get started'} onPress={signUp} testID="hero-signup" /><Button title="I’m already a member" kind="secondary" onPress={logIn} testID="hero-login" /></>}
              </Row>
              <Text variant="caption" faint>Made for real-life adventures. Free to get started.</Text>
            </View>
            {/* The streets, lit like it is outside right now (this device's clock). */}
            <View style={[styles.heroImageWrap, { minHeight: wide ? 480 : 310 }]}>
              <MapArt seed="tripley-landing" now={now} place={null} route={mapTheme.primary} />
              <Glass theme={mapTheme} style={styles.photoLabel}>
                <Text variant="caption" color={mapTheme.textMuted} style={{ fontFamily: FONT.mono, fontWeight: '600', fontSize: 12, letterSpacing: 1 }}>LESS PLANNING CHAOS</Text>
                <Text style={{ fontFamily: FONT.sans, color: mapTheme.text, fontSize: 26, fontWeight: '600', lineHeight: 31, letterSpacing: -0.6 }}>More “remember when?”</Text>
                <Text color={mapTheme.textMuted} style={{ fontSize: 14 }}>One shared space for the whole journey.</Text>
              </Glass>
            </View>
          </View>
        </Section>

        <Section alt>
          <View style={{ gap: 10, marginBottom: 24 }}>
            <Eyebrow>YOUR NEXT CHAPTER</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>Where could your crew go?</Text>
            <Text muted style={{ fontSize: 16 }}>A little inspiration for the group chat.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
            {DESTINATIONS.map((d, i) => <View key={d.name} style={{ flex: 1, minWidth: width < 650 ? '100%' : 190, height: 245, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.surfaceAlt }}>
              <Image source={{ uri: d.image }} contentFit="cover" style={StyleSheet.absoluteFill} transition={250} />
              <View style={styles.destinationShade} />
              <View style={{ position: 'absolute', left: 18, right: 18, bottom: 18, gap: 4 }}>
                <Text style={{ fontFamily: FONT.sans, color: '#FFFFFF', fontSize: 25, fontWeight: '600', letterSpacing: -0.5 }}>{d.name}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>{d.note}</Text>
              </View>
              <View style={styles.destinationNumber}><Text style={{ fontFamily: FONT.mono, color: '#F2F5F7', fontWeight: '600', fontSize: 12 }}>0{i + 1}</Text></View>
            </View>)}
          </View>
        </Section>

        <Section>
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 36, alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 12 }}>
              <Eyebrow>THE WHOLE TRIP, IN SYNC</Eyebrow>
              <Text variant="title" style={{ fontSize: 35, letterSpacing: -1 }}>The group chat has met its match.</Text>
              <Text muted style={{ fontSize: 16, lineHeight: 25 }}>No more scattered screenshots, mystery payments or “wait, what time are we leaving?” Keep the details together so you can focus on being there.</Text>
            </View>
            <View style={{ flex: 1.2, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {['Shared plans & maps', 'Group votes & decisions', 'Bookings & documents', 'Live location by choice', 'Expenses & settle-ups', 'Albums & trip memories'].map((label, i) => <View key={label} style={{ width: '48%', minHeight: 82, padding: 14, borderRadius: 16, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, justifyContent: 'space-between' }}><Icon name={(['location', 'pin', 'link', 'navigate', 'balances', 'trip'] as IconName[])[i]} color={t.primary} size={20} /><Text style={{ fontWeight: '600', color: t.text }}>{label}</Text></View>)}
            </View>
          </View>
        </Section>

        <Section alt>
          <View style={{ gap: 10, marginBottom: 24 }}>
            <Eyebrow>BUILT FOR THE WAY FRIENDS TRAVEL</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>Everything clicks into place.</Text>
            <Text muted style={{ fontSize: 16 }}>Thoughtful tools for the messy, brilliant reality of group travel.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -7 }}>
            {FEATURES.map((f, i) => <View key={f.title} style={{ width: `${100 / cols}%`, padding: 7 }}>
              <View style={{ flex: 1, minHeight: 190, backgroundColor: t.bg, borderRadius: 18, padding: 19, gap: 12, borderWidth: 1, borderColor: t.border }}>
                <View style={{ width: 43, height: 43, borderRadius: 14, backgroundColor: tints(t)[i % 4].soft, alignItems: 'center', justifyContent: 'center' }}><Icon name={f.icon} size={21} color={tints(t)[i % 4].fg} /></View>
                <Text variant="heading">{f.title}</Text>
                <Text muted>{f.body}</Text>
              </View>
            </View>)}
          </View>
        </Section>

        <Section>
          <View style={{ gap: 10, marginBottom: 26 }}>
            <Eyebrow>THREE STEPS. BIG MEMORIES.</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>From “what if?” to “we did that.”</Text>
          </View>
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 14 }}>
            {STEPS.map((s, i) => <View key={s.title} style={{ flex: 1, padding: 21, borderRadius: 18, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, gap: 12 }}>
              <Text style={{ fontFamily: FONT.mono, color: t.primary, fontWeight: '600', fontSize: 13, letterSpacing: 1 }}>STEP 0{i + 1}</Text>
              <Text variant="heading" style={{ fontSize: 20 }}>{s.title}</Text>
              <Text muted>{s.body}</Text>
            </View>)}
          </View>
        </Section>

        <Section alt>
          <View style={{ alignItems: 'center', gap: 16, paddingVertical: 16 }}>
            <Text style={{ fontFamily: FONT.mono, fontSize: 12, fontWeight: '600', letterSpacing: 1.5, color: t.primary }}>YOUR PEOPLE. YOUR PLACES. YOUR STORY.</Text>
            <Text variant="title" center style={{ fontSize: wide ? 42 : 33, letterSpacing: -1 }}>The best part is going together.</Text>
            <Text muted center style={{ fontSize: 16, maxWidth: 560 }}>Bring your crew onto Tripley and spend less time organizing the trip — and more time actually living it.</Text>
            {signedIn ? <Button title="Go to my trips" onPress={myTrips} style={{ paddingHorizontal: 24 }} /> : <Row gap={space.sm} style={{ flexWrap: 'wrap', justifyContent: 'center' }}><Button title={accounts ? 'Create your free account' : 'Get started'} onPress={signUp} testID="footer-signup" /><Button title="I have an account" kind="secondary" onPress={logIn} /></Row>}
          </View>
        </Section>

        <View style={{ paddingVertical: space.xl, paddingHorizontal: space.lg }}>
          <Stack gap={space.sm} style={styles.container}>
            <Text variant="caption" faint>Location sharing is optional, visible only to people on your trip and can be stopped at any time.</Text>
            <Row gap={space.lg} style={{ flexWrap: 'wrap' }}>
              <Text variant="caption" faint>© {new Date().getFullYear()} Tripley</Text>
              <Link href="/why-tripley" style={{ color: t.textMuted, fontSize: 13, textDecorationLine: 'underline' }} testID="link-why">Why Tripley</Link>
              <LegalLinks />
            </Row>
          </Stack>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', maxWidth: 1160, alignSelf: 'center' },
  hero: { width: '100%', maxWidth: 1160, alignSelf: 'center', overflow: 'hidden', borderRadius: radius.lg, borderWidth: 1 },
  heroImageWrap: { flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative', justifyContent: 'flex-end' },
  photoLabel: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 6 },
  destinationShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(7,18,27,0.12)' },
  destinationNumber: { position: 'absolute', top: 14, left: 14, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: 'rgba(8,10,13,0.72)' },
});
