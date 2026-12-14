import { Link, router, useLocalSearchParams } from 'expo-router';
import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FONT } from '@/fonts';
import { hasAuth } from '@/lib/auth-methods';
import { paperOf, STEP_STICKERS, STICKERS } from '@/lib/landing-colours';
import { useAuth } from '@/providers/AuthProvider';
import { radius, space, tints, useTheme } from '@/theme';
import { Brand } from './AuthLayout';
import { Icon, type IconName } from './Icon';
import { PaperDots, PostcardCollage, SceneAmalfi, SceneKyoto, SceneLisbon } from './LandingArt';
import { LegalLinks } from './Legal';
import { Banner, Button, Row, Stack, Text } from './ui';

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  { icon: 'location', title: 'Your crew, on the map', body: 'See where everyone’s at while the trip’s on. Sharing is always your call, and you can pause it any time.' },
  { icon: 'pin', title: 'Arrival alerts and pins', body: 'Pin the hotel or the meeting spot and get a ping when your friends roll in.' },
  { icon: 'navigate', title: 'Find a lost friend', body: 'Lost someone at the market or the festival? A simple arrow points you back to them.' },
  { icon: 'bills', title: 'Split bills item by item', body: 'Who had the lobster? Split each item fairly, with tax, tips, discounts and currencies sorted.' },
  { icon: 'balances', title: 'Settle up in a tap', body: 'See who owes what, minus the awkward “so… about that dinner” texts.' },
  { icon: 'wallet', title: 'Cash kitty', body: 'Chip in for taxis, snacks and little adventures. Tripley keeps the tally, so nobody has to.' },
  { icon: 'refresh', title: 'Travel in any currency', body: 'Pesos, baht or euros: each bill locks in that day’s exchange rate.' },
  { icon: 'cloudOff', title: 'Works offline', body: 'No signal on the mountain? Keep planning and adding bills. It all syncs when you’re back.' },
  { icon: 'link', title: 'Bring everyone along', body: 'Share a link or a QR code. Friends can hop in straight from a browser, no download needed.' },
];

const DESTINATIONS = [
  { name: 'Lisbon', note: 'Colourful streets & late nights', tag: 'City break', Scene: SceneLisbon },
  { name: 'Kyoto', note: 'Quiet mornings & hidden lanes', tag: 'Slow travel', Scene: SceneKyoto },
  { name: 'Amalfi Coast', note: 'Sea air & spontaneous stops', tag: 'Road trip', Scene: SceneAmalfi },
];

const STEPS = [
  { title: 'Dream it up', body: 'Start with a place, a date or just a group chat full of ideas.' },
  { title: 'Make the call together', body: 'Compare ideas, vote on plans and get everyone on the same page.' },
  { title: 'Go make it happen', body: 'Map, plans, bookings and money in one place. Now go!' },
];

function Section({ children, alt }: { children: ReactNode; alt?: boolean }) {
  const t = useTheme();
  return <View style={{ backgroundColor: alt ? t.surface : paperOf(t).bg, paddingVertical: 54, paddingHorizontal: space.lg }}><View style={styles.container}>{children}</View></View>;
}

/** A small label above a heading, in coral. */
function Eyebrow({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text color={t.coralText} style={{ fontWeight: '600', fontSize: 15 }}>{children}</Text>;
}

export function Landing() {
  const t = useTheme();
  const paper = paperOf(t);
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
  const headline = { fontFamily: FONT.sans, fontSize: wide ? 58 : 42, lineHeight: wide ? 64 : 48, fontWeight: '600', letterSpacing: -2 } as const;
  // The postcards take about half the row on wide screens and the full width on phones.
  const inner = Math.min(width - space.lg * 2, 1160);
  const collage = Math.round(wide ? Math.min(600, inner * 0.52) : Math.min(600, inner));
  // A hand-drawn coral squiggle under "together." (a wavy underline on the web; a plain one on phones).
  const squiggle = (Platform.OS === 'web'
    ? { textDecorationLine: 'underline', textDecorationStyle: 'wavy', textDecorationColor: t.coral, textDecorationThickness: '4px', textUnderlineOffset: wide ? '14px' : '10px' }
    : { textDecorationLine: 'underline', textDecorationColor: t.coral }) as unknown as TextStyle;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: paper.bg }}>
      <ScrollView ref={scroll} contentContainerStyle={{ flexGrow: 1 }}>
        {/* Warm paper with a dot grid behind the header and the hero. */}
        <View style={{ backgroundColor: paper.bg, overflow: 'hidden' }}>
          <PaperDots color={paper.dot} id="landing-hero-dots" />
          <View style={{ paddingHorizontal: space.lg, paddingVertical: 14 }}>
            <Row style={[styles.container, { justifyContent: 'space-between', alignItems: 'center' }]}>
              <Brand onPress={() => scroll.current?.scrollTo({ y: 0, animated: true })} />
              {signedIn ? <Button title="My trips" icon="trip" small onPress={myTrips} testID="nav-trips" /> : <Row gap={space.sm}><Button title="Log in" kind="secondary" small onPress={logIn} testID="nav-login" />{accounts ? <Button title="Join Tripley" small onPress={signUp} testID="nav-signup" /> : null}</Row>}
            </Row>
          </View>

          {deleted === '1' && !signedIn ? <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg }}><View style={styles.container} testID="account-deleted"><Banner tone="success" title="Your account was deleted" icon="check">Your sign-in details, posts and photos are gone. Thanks for travelling with Tripley.</Banner></View></View> : null}

          <View style={{ paddingHorizontal: space.lg, paddingTop: wide ? 36 : 20, paddingBottom: wide ? 72 : 44 }}>
            {/* Side by side on wide screens; stacked on phones, text first. */}
            <View style={[styles.container, { flexDirection: wide ? 'row' : 'column', alignItems: 'center', gap: wide ? 48 : 32 }]}>
              <View style={[{ gap: 18, alignSelf: 'stretch', justifyContent: 'center' }, wide && { flex: 1 }]}>
                <Eyebrow>Group trips, minus the chaos</Eyebrow>
                <Text style={[headline, { color: t.text }]}>Good trips are better <Text style={[headline, squiggle, { color: t.primary }]}>together.</Text></Text>
                <Text muted style={{ fontSize: 17, lineHeight: 26, maxWidth: 520 }}>From the first “where should we go?” to the last “send me that photo!” Make the plan, round up your people and go.</Text>
                <Row gap={space.sm} style={{ flexWrap: 'wrap', marginTop: 4 }}>
                  {signedIn ? <><Button title="Explore my trips" onPress={myTrips} testID="hero-trips" /><Button title="Start a trip" kind="secondary" onPress={() => router.push('/trips/new')} /></> : <><Button title={accounts ? 'Start exploring — it’s free' : 'Get started'} onPress={signUp} testID="hero-signup" /><Button title="I’ve got an account" kind="secondary" onPress={logIn} testID="hero-login" /></>}
                </Row>
                <Text variant="caption" faint>Free to start. Zero spreadsheets required.</Text>
              </View>
              <PostcardCollage width={collage} />
            </View>
          </View>
        </View>

        <Section alt>
          <View style={{ gap: 10, marginBottom: 24 }}>
            <Eyebrow>Need a little inspo?</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>Where could your crew go?</Text>
            <Text muted style={{ fontSize: 16 }}>Fuel for the group chat.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
            {DESTINATIONS.map(({ name, note, tag, Scene }, i) => {
              const tint = tints(t)[i + 1];
              return (
                <View key={name} style={{ flex: 1, minWidth: width < 650 ? '100%' : 190, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, boxShadow: t.shadow }}>
                  <View style={{ height: 190 }}>
                    <Scene id={`dest-${i}`} />
                    <View style={styles.destinationNumber}><Text style={{ fontFamily: FONT.mono, color: STICKERS.number.fg, fontWeight: '600', fontSize: 12 }}>0{i + 1}</Text></View>
                  </View>
                  <View style={{ padding: 18, gap: 4 }}>
                    <Text style={{ fontFamily: FONT.sans, color: t.text, fontSize: 22, fontWeight: '600', letterSpacing: -0.4 }}>{name}</Text>
                    <Text muted style={{ fontSize: 14 }}>{note}</Text>
                    <View style={{ alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: tint.soft }}>
                      <Text style={{ color: tint.fg, fontWeight: '600', fontSize: 12 }}>{tag}</Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </Section>

        <Section>
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 36, alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 12 }}>
              <Eyebrow>Everyone on the same page</Eyebrow>
              <Text variant="title" style={{ fontSize: 35, letterSpacing: -1 }}>The group chat has met its match.</Text>
              <Text muted style={{ fontSize: 16, lineHeight: 25 }}>No more scattered screenshots, mystery payments or “wait, what time are we leaving?” Keep the details together so you can focus on being there.</Text>
            </View>
            <View style={{ flex: 1.2, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {['Shared plans & maps', 'Group votes & decisions', 'Bookings & documents', 'Live location by choice', 'Expenses & settle-ups', 'Albums & trip memories'].map((label, i) => {
                const tint = tints(t)[i % 4];
                return (
                  <View key={label} style={{ width: '48%', minHeight: 92, padding: 14, borderRadius: 16, backgroundColor: t.surface, borderWidth: 1, borderColor: paper.line, justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: tint.soft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={(['location', 'pin', 'link', 'navigate', 'balances', 'trip'] as IconName[])[i]} color={tint.fg} size={19} />
                    </View>
                    <Text style={{ fontWeight: '600', color: t.text }}>{label}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </Section>

        <Section alt>
          <View style={{ gap: 10, marginBottom: 24 }}>
            <Eyebrow>Built for trips with friends</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>Everything clicks into place.</Text>
            <Text muted style={{ fontSize: 16 }}>Thoughtful tools for the messy, brilliant reality of group travel.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -7 }}>
            {FEATURES.map((f, i) => <View key={f.title} style={{ width: `${100 / cols}%`, padding: 7 }}>
              <View style={{ flex: 1, minHeight: 190, backgroundColor: paper.bg, borderRadius: 18, padding: 19, gap: 12, borderWidth: 1, borderColor: paper.line }}>
                <View style={{ width: 43, height: 43, borderRadius: 14, backgroundColor: tints(t)[i % 4].soft, alignItems: 'center', justifyContent: 'center' }}><Icon name={f.icon} size={21} color={tints(t)[i % 4].fg} /></View>
                <Text variant="heading">{f.title}</Text>
                <Text muted>{f.body}</Text>
              </View>
            </View>)}
          </View>
        </Section>

        <Section>
          <View style={{ gap: 10, marginBottom: 26 }}>
            <Eyebrow>Three steps. Big memories.</Eyebrow>
            <Text variant="title" style={{ fontSize: 34, letterSpacing: -1 }}>From “what if?” to “we did that.”</Text>
          </View>
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 14 }}>
            {STEPS.map((s, i) => <View key={s.title} style={{ flex: 1, padding: 21, borderRadius: 18, backgroundColor: t.surface, borderWidth: 1, borderColor: paper.line, gap: 12 }}>
              <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: STEP_STICKERS[i].bg, transform: [{ rotate: STEP_STICKERS[i].rotate }], boxShadow: '0px 4px 12px rgba(14,19,24,0.12)' }}>
                <Text style={{ color: STEP_STICKERS[i].fg, fontWeight: '700', fontSize: 14 }}>Step {i + 1}</Text>
              </View>
              <Text variant="heading" style={{ fontSize: 20 }}>{s.title}</Text>
              <Text muted>{s.body}</Text>
            </View>)}
          </View>
        </Section>

        <Section alt>
          <View style={{ alignItems: 'center', gap: 16, paddingVertical: 16 }}>
            <Eyebrow>Your people. Your places. Your story.</Eyebrow>
            <Text variant="title" center style={{ fontSize: wide ? 42 : 33, letterSpacing: -1 }}>The best part is going together.</Text>
            <Text muted center style={{ fontSize: 16, maxWidth: 560 }}>Bring your crew onto Tripley. Less herding cats, more making memories.</Text>
            {signedIn ? <Button title="Go to my trips" onPress={myTrips} style={{ paddingHorizontal: 24 }} /> : <Row gap={space.sm} style={{ flexWrap: 'wrap', justifyContent: 'center' }}><Button title={accounts ? 'Create your free account' : 'Get started'} onPress={signUp} testID="footer-signup" /><Button title="I’ve got an account" kind="secondary" onPress={logIn} /></Row>}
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
  destinationNumber: { position: 'absolute', top: 14, left: 14, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: STICKERS.number.bg },
});
