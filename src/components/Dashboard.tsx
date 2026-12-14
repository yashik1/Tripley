/**
 * The signed-in home: a welcome, the trip that matters most right now, quick
 * actions, reminders worked out from the group's real data, recent activity,
 * and the rest of your trips. New users get a short onboarding instead.
 * It wears the landing page's "postcards & stickers" look: warm dotted paper,
 * the featured trip as a stamped postcard, and shortcuts as stickers.
 */
import { AnalyticsPrompt } from '@/components/Analytics';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack as RouterStack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, View, type PressableStateCallbackType } from 'react-native';

import { Brand } from '@/components/AuthLayout';
import { Icon, type IconName } from '@/components/Icon';
import { PaperDots, PostcardCollage, PrintFrame, squiggle, Stamp, StickerChip } from '@/components/PostcardArt';
import { AvatarStack, Postcard, ProgressBar, Skeleton, TripCover } from '@/components/Travel';
import { cityOf, TripHero } from '@/components/TripHero';
import { FONT } from '@/fonts';
import { Avatar, Banner, Button, Card, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { tripPlacePhoto } from '@/lib/place-photo';
import { respondToInvitation } from '@/lib/api';
import { formatMoney } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { firstName, formatDateRange, timeAgo, todayISO } from '@/lib/format';
import { isGuest } from '@/lib/guest';
import { notificationIcon, openNotification } from '@/lib/notification-routes';
import { takePendingJoin } from '@/lib/pending-join';
import { keys, useInvitations, useItinerary, useNotifications, usePolls, useRecentPosts, useRsvps, useTripOverview, useTrips } from '@/lib/queries';
import { pollIsOpen } from '@/lib/group-decisions';
import { ActivityRow } from '@/components/ActivityRow';
import { OfflineNote } from '@/components/OfflineNote';
import { paperOf, STEP_STICKERS, statusSticker } from '@/lib/postcard-colours';
import { featuredTrip, greeting, groupTrips, isArchived, planningSteps, tripStatus } from '@/lib/trip-status';
import { packingStep } from '@/lib/preparation';
import type { TripStats, TripWithCount } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { radius, space, tints, useSunHomePlace, useTheme } from '@/theme';

export function Dashboard() {
  const t = useTheme();
  const paper = paperOf(t);
  const qc = useQueryClient();
  const { profile, user } = useAuth();
  const me = user?.id ?? '';
  const trips = useTrips();
  const overview = useTripOverview();
  const invitations = useInvitations();
  const notifications = useNotifications();
  const recent = useRecentPosts();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = todayISO();

  useEffect(() => {
    takePendingJoin().then((code) => {
      if (code) router.push({ pathname: '/join/[code]', params: { code, auto: '1' } });
    });
  }, []);

  const all = useMemo(() => trips.data ?? [], [trips.data]);
  const featured = useMemo(() => featuredTrip(all.filter((x) => !isArchived(x)), today), [all, today]);
  const groups = useMemo(() => groupTrips(all, today, featured?.id), [all, today, featured?.id]);
  const [showArchived, setShowArchived] = useState(false);
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;
  const name = firstName(profile?.display_name || 'there');
  const status = featured ? tripStatus(featured, today) : null;
  const welcome = !featured
    ? all.length
      ? 'Where to next? The world isn’t going to explore itself.'
      : 'Plan it together, snap the moments, split the bills without the drama.'
    : status?.kind === 'ongoing'
      ? `You're on ${featured.name}${status.countdown ? ` (${status.countdown.toLowerCase()})` : ''}. Go make some memories!`
      : status?.kind === 'upcoming'
        ? `${status.daysToGo === 1 ? '1 sleep' : `${status.daysToGo} sleeps`} until ${featured.name}. Time to get excited!`
        : `${featured.name} is taking shape. Pick some dates and make it official.`;

  const refresh = () => {
    trips.refetch();
    overview.refetch();
    invitations.refetch();
    notifications.refetch();
    recent.refetch();
  };

  const respond = async (id: string, accept: boolean) => {
    setBusy(id);
    setError(null);
    try {
      const tripId = await respondToInvitation(id, accept);
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.invitations }),
        qc.invalidateQueries({ queryKey: keys.trips }),
        qc.invalidateQueries({ queryKey: keys.overview }),
        qc.invalidateQueries({ queryKey: keys.sharing }),
      ]);
      if (accept) router.push(`/trip/${tripId}/overview`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const goTripOr = (path: string) => (featured ? router.push(`/trip/${featured.id}/${path}`) : router.push('/trips/new'));
  // With the Sun appearance, the app outside a trip follows the sun where this trip is going.
  useSunHomePlace(featured ? { lat: featured.destination_lat, lng: featured.destination_lng } : null);

  return (
    <>
      <RouterStack.Screen
        options={{
          headerShown: true,
          title: 'Tripley',
          headerStyle: { backgroundColor: paper.bg },
          headerTitle: () => <Brand size={18} onPress={() => router.push('/home')} testID="header-home" />,
        }}
      />
      <OfflineNote updatedAt={trips.dataUpdatedAt || undefined} />
      <Screen
        bg={paper.bg}
        underlay={<PaperDots color={paper.dot} id="home-dots" />}
        refreshControl={<RefreshControl refreshing={trips.isRefetching} onRefresh={refresh} />}>
        <AnalyticsPrompt />
        {/* A. Welcome */}
        <View style={{ gap: space.sm }}>
        <Row gap={space.md} align="center">
          <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => router.push('/profile')} testID="home-profile">
            <Avatar id={me || 'me'} name={profile?.display_name || '?'} url={profile?.avatar_url} size={44} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text variant="caption" color={t.coralText} style={{ fontWeight: '600' }}>{greeting(new Date().getHours())}</Text>
            {/* Room below the line so the squiggle under the name isn't cut off. */}
            <Text variant="title" numberOfLines={1} style={{ fontSize: 26, lineHeight: 32, paddingBottom: 6 }}>
              Hey <Text variant="title" style={[{ fontSize: 26, lineHeight: 32 }, squiggle(t.coral, 6, 3)]}>{name}</Text>!
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            onPress={() => router.push('/notifications')}
            testID="home-bell"
            style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bell" size={22} color={t.text} />
            {unread > 0 ? (
              <View
                style={{
                  position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9,
                  backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                }}>
                <Text variant="caption" color={t.primaryText} style={{ fontSize: 10, lineHeight: 12, fontWeight: '700' }}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            ) : null}
          </Pressable>
        </Row>
        <Text muted>{welcome}</Text>
        </View>

        {isGuest(user) ? (
          <Banner
            tone="warning"
            title="Save your account"
            icon="person"
            action={<Button title="Save my account" small onPress={() => router.push('/profile')} testID="home-save-account" style={{ alignSelf: 'flex-start' }} />}>
            You&apos;re using a guest account, which only lives in this browser. Add an email and password to keep your trips and log in anywhere.
          </Banner>
        ) : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}

        {(invitations.data ?? []).length > 0 ? (
          <Stack gap={space.sm}>
            <SectionTitle>You’re invited!</SectionTitle>
            {invitations.data!.map((inv) => (
              <Card key={inv.invitation_id}>
                <Row gap={space.md}>
                  <PrintFrame tilt={-3}>
                    <View style={{ width: 46, height: 46 }}>
                      <Postcard seed={inv.trip_id} />
                    </View>
                  </PrintFrame>
                  <View style={{ flex: 1 }}>
                    <Text variant="heading" numberOfLines={1}>{inv.trip_name}</Text>
                    <Text variant="caption" muted>
                      {inv.invited_by_name} invited you · {inv.member_count} {inv.member_count === 1 ? 'person' : 'people'}
                      {formatDateRange(inv.starts_on, inv.ends_on) ? ` · ${formatDateRange(inv.starts_on, inv.ends_on)}` : ''}
                    </Text>
                  </View>
                </Row>
                <Row>
                  <Button title="Join trip" small onPress={() => respond(inv.invitation_id, true)} loading={busy === inv.invitation_id} style={{ flex: 1 }} />
                  <Button title="Decline" small kind="secondary" onPress={() => respond(inv.invitation_id, false)} style={{ flex: 1 }} />
                </Row>
              </Card>
            ))}
          </Stack>
        ) : null}

        {trips.isLoading ? (
          <Stack gap={space.md}>
            <Skeleton height={300} rounded={radius.lg} />
            <Row gap={space.sm}>
              {[0, 1, 2].map((i) => <Skeleton key={i} height={92} rounded={radius.lg} style={{ flex: 1 }} />)}
            </Row>
          </Stack>
        ) : trips.error && all.length === 0 ? (
          <Banner tone="danger" title="Couldn't load your trips" action={<Button title="Try again" small kind="secondary" onPress={refresh} />}>
            {errorMessage(trips.error)}
          </Banner>
        ) : all.length === 0 ? (
          <Onboarding />
        ) : (
          <>
            {/* B. The trip that matters most right now */}
            {featured ? <FeaturedTrip trip={featured} stats={overview.data?.[featured.id]} /> : null}

            {/* C. Quick actions */}
            <Stack gap={space.sm}>
              <SectionTitle>Jump right in</SectionTitle>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingVertical: space.xs }}>
                <StickerAction i={0} icon="add" label="Create a trip" onPress={() => router.push('/trips/new')} testID="new-trip" />
                <StickerAction i={1} icon="ticket" label="Join a trip" onPress={() => router.push('/join')} testID="join-trip-code" />
                <StickerAction i={2} icon="personAdd" label="Invite friends" onPress={() => goTripOr('invite')} testID="quick-invite" />
                <StickerAction i={3} icon="explore" label="Explore ideas" onPress={() => router.push('/explore')} testID="quick-explore" />
                <StickerAction i={4} icon="calendar" label="Add an activity" onPress={() => goTripOr('plan/new')} testID="quick-activity" />
              </View>
            </Stack>

            {/* E. Reminders from real data */}
            {featured ? <Reminders trip={featured} stats={overview.data?.[featured.id]} me={me} /> : null}

            {/* D. Recent activity: the group's posts, or notifications before anyone has posted */}
            {(recent.data ?? []).length > 0 ? (
              <Stack gap={space.sm}>
                <SectionTitle action={<Button title="Notifications" kind="ghost" small onPress={() => router.push('/notifications')} />}>What the crew’s been up to</SectionTitle>
                <Card style={{ paddingVertical: space.xs, gap: 0 }} testID="recent-activity">
                  {recent.data!.map((p, i) => (
                    <ActivityRow key={p.id} post={p} me={me} showTrip={all.length > 1} first={i === 0} />
                  ))}
                </Card>
              </Stack>
            ) : (notifications.data ?? []).length > 0 ? (
              <Stack gap={space.sm}>
                <SectionTitle action={<Button title="See all" kind="ghost" small onPress={() => router.push('/notifications')} />}>What the crew’s been up to</SectionTitle>
                <Card style={{ paddingVertical: space.xs, gap: 0 }}>
                  {notifications.data!.slice(0, 5).map((n, i) => (
                    <Pressable
                      key={n.id}
                      onPress={() => openNotification(n)}
                      accessibilityRole="button"
                      style={({ pressed }) => ({
                        flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: space.sm,
                        borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.border, opacity: pressed ? 0.7 : 1,
                      })}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: n.read_at ? t.surfaceAlt : t.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={notificationIcon(n.kind)} size={18} color={n.read_at ? t.textMuted : t.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text variant="caption" numberOfLines={2} style={{ fontWeight: n.read_at ? '400' : '600' }}>{n.body}</Text>
                        <Text variant="caption" faint>{n.title} · {timeAgo(n.created_at)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </Card>
              </Stack>
            ) : null}

            {/* The rest of your trips, in sections */}
            {(
              [
                ['On now & coming up', groups.onNow, 'trips-on-now'],
                ['In the works', groups.planning, 'trips-planning'],
                ['Been there, done that', groups.past, 'trips-past'],
              ] as const
            ).map(([title, list, testID]) =>
              list.length > 0 ? (
                <Stack key={title} gap={space.sm} testID={testID}>
                  <SectionTitle>{title}</SectionTitle>
                  {list.map((trip) => <TripCard key={trip.id} trip={trip} stats={overview.data?.[trip.id]} me={me} />)}
                </Stack>
              ) : null,
            )}
            {groups.archived.length > 0 ? (
              <Stack gap={space.sm} testID="trips-archived">
                <SectionTitle
                  action={
                    <Button title={showArchived ? 'Hide' : 'Show'} kind="ghost" small onPress={() => setShowArchived(!showArchived)} testID="trips-archived-toggle" />
                  }>
                  {`Archived (${groups.archived.length})`}
                </SectionTitle>
                {showArchived ? groups.archived.map((trip) => <TripCard key={trip.id} trip={trip} stats={overview.data?.[trip.id]} me={me} />) : null}
              </Stack>
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}

function people(trip: TripWithCount) {
  return (trip.members ?? []).map((m) => ({ id: m.user_id, name: m.profile?.display_name || 'Friend', url: m.profile?.avatar_url }));
}

function FeaturedTrip({ trip, stats }: { trip: TripWithCount; stats?: TripStats }) {
  const t = useTheme();
  const today = todayISO();
  const status = tripStatus(trip, today);
  const progress = planningSteps(trip, stats, [packingStep(stats)]);
  const next = progress.steps.find((s) => !s.done);
  const count = trip.trip_members?.[0]?.count ?? 1;
  const open = () => router.push(`/trip/${trip.id}/overview`);
  const city = cityOf(trip.destination);
  return (
    // A postcard: the trip's map as the picture in a white border, stamped with where it's going.
    <View style={{ paddingTop: city ? 10 : 0 }}>
      <Card raised style={{ padding: 10, gap: 0 }} testID="featured-trip">
        <View style={{ borderRadius: radius.md, overflow: 'hidden' }}>
          <TripHero trip={trip} countdown={status.countdown} onOpen={open} />
        </View>
        <View style={{ padding: space.md, paddingTop: space.lg, gap: space.md }}>
          <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
            <Row gap={space.sm} style={{ flexShrink: 1 }}>
              <AvatarStack people={people(trip)} total={count} />
              <Text variant="caption" muted numberOfLines={1} style={{ flexShrink: 1 }}>{count === 1 ? 'Party of one (for now)' : `${count} travellers`}</Text>
            </Row>
            <StickerChip label={status.label} colours={statusSticker(status.kind, t)} tilt={-4} testID="featured-status" />
          </Row>
          {status.kind !== 'completed' ? (
            <View style={{ gap: 6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="label">Trip prep</Text>
                <Text variant="label" muted style={{ fontFamily: FONT.mono }} testID="featured-progress">{progress.percent}%</Text>
              </Row>
              <ProgressBar value={progress.percent} color={t.primary} height={4} label={`Trip prep: ${progress.done} of ${progress.steps.length} sorted`} />
              <Text variant="caption" muted>
                {next ? `${progress.done} of ${progress.steps.length} sorted · Up next: ${next.label.toLowerCase()}` : 'All sorted. Go have the best time!'}
              </Text>
            </View>
          ) : null}
          <Button title="Jump into the trip" icon="trip" onPress={open} testID="open-featured-trip" />
        </View>
      </Card>
      {city ? <Stamp title={city} subtitle={formatDateRange(trip.starts_on, trip.ends_on)} style={{ position: 'absolute', top: 0, right: -4 }} /> : null}
    </View>
  );
}

/** A shortcut on home, made to look like a sticker: a soft colour, a white edge and a slight tilt. */
const STICKER_TILTS = [-2, 1.5, -1, 2, -1.5];
function StickerAction({ i, icon, label, onPress, testID }: { i: number; icon: IconName; label: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  const { fg, soft } = tints(t)[i % 4];
  const tilt = STICKER_TILTS[i % STICKER_TILTS.length];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) => ({
        flexBasis: 96,
        flexGrow: 1,
        minHeight: 96,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.sm,
        padding: space.sm,
        borderRadius: radius.lg,
        backgroundColor: soft,
        borderWidth: 3,
        borderColor: t.surface,
        boxShadow: '0px 4px 12px rgba(14,19,24,0.12)',
        transform: [{ rotate: `${hovered ? 0 : tilt}deg` }, { scale: pressed ? 0.96 : hovered ? 1.03 : 1 }],
      })}>
      <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={fg} />
      </View>
      <Text variant="caption" center style={{ fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/** Nudges that come from the group's actual plans. Nothing is shown without real data behind it. */
function Reminders({ trip, stats, me }: { trip: TripWithCount; stats?: TripStats; me: string }) {
  const t = useTheme();
  const itinerary = useItinerary(trip.id);
  const rsvps = useRsvps(trip.id);
  const polls = usePolls(trip.id);
  const today = todayISO();
  const items: { key: string; icon: IconName; text: string; onPress: () => void; color: string; soft: string }[] = [];
  const unanswered = (itinerary.data ?? []).filter(
    (i) => i.day >= today && !(rsvps.data ?? []).some((r) => r.item_id === i.id && r.user_id === me),
  );
  if (unanswered.length > 0) {
    items.push({
      key: 'rsvp',
      icon: 'calendar',
      text: unanswered.length === 1 ? `Are you in? ${unanswered[0].title}` : `Are you in? ${unanswered.length} plans need your answer`,
      onPress: () => router.push(`/trip/${trip.id}/plan`),
      color: t.primary,
      soft: t.primarySoft,
    });
  }
  const toVote = (polls.data ?? []).filter((p) => pollIsOpen(p) && !p.poll_votes.some((v) => v.user_id === me));
  if (toVote.length > 0) {
    items.push({
      key: 'poll',
      icon: 'poll',
      text: toVote.length === 1 ? `Vote: ${toVote[0].question}` : `${toVote.length} polls want your vote`,
      onPress: () => router.push(`/trip/${trip.id}/polls`),
      color: t.coralText,
      soft: t.coralSoft,
    });
  }
  if (stats && Number(stats.members) < 2) {
    items.push({ key: 'invite', icon: 'personAdd', text: 'Invite your travel buddies', onPress: () => router.push(`/trip/${trip.id}/invite`), color: t.yellowText, soft: t.yellowSoft });
  }
  if (stats && !stats.stay_pinned && tripStatus(trip, today).kind !== 'completed') {
    items.push({ key: 'stay', icon: 'pin', text: "Pin where you're staying", onPress: () => router.push(`/trip/${trip.id}/map`), color: t.coralText, soft: t.coralSoft });
  }
  if (stats && Number(stats.stops) === 0 && (itinerary.data ?? []).length === 0) {
    items.push({ key: 'plan', icon: 'idea', text: 'Add the first plan. Brunch counts!', onPress: () => router.push(`/trip/${trip.id}/plan/new`), color: t.sky, soft: t.skySoft });
  }
  if (items.length === 0) return null;
  return (
    <Stack gap={space.sm}>
      <SectionTitle>To do for {trip.name}</SectionTitle>
      <Card style={{ paddingVertical: space.xs, gap: 0 }} testID="reminders">
        {items.slice(0, 4).map((r, i) => (
          <Pressable
            key={r.key}
            onPress={r.onPress}
            accessibilityRole="button"
            testID={`reminder-${r.key}`}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm,
              borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.border, opacity: pressed ? 0.7 : 1,
            })}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: r.soft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={r.icon} size={18} color={r.color} />
            </View>
            <Text style={{ flex: 1 }}>{r.text}</Text>
            <Icon name="chevron" size={16} color={t.textFaint} />
          </Pressable>
        ))}
      </Card>
    </Stack>
  );
}

export function TripCard({ trip, stats, me }: { trip: TripWithCount; stats?: TripStats; me: string }) {
  const t = useTheme();
  const status = tripStatus(trip, todayISO());
  const count = trip.trip_members?.[0]?.count ?? 1;
  const dates = formatDateRange(trip.starts_on, trip.ends_on);
  const progress = planningSteps(trip, stats, [packingStep(stats)]);
  return (
    <Card onPress={() => router.push(`/trip/${trip.id}/overview`)} accessibilityLabel={`Open ${trip.name}`} testID={`trip-card-${trip.name}`}>
      <Row gap={space.md} align="flex-start">
        <PrintFrame tilt={trip.id.charCodeAt(0) % 2 ? -3 : 3} style={{ marginTop: 2 }}>
          <TripCover seed={trip.id} path={trip.cover_path} theme={trip.theme} place={tripPlacePhoto(trip)} height={64} rounded={2} style={{ width: 64 }} />
        </PrintFrame>
        <View style={{ flex: 1, gap: 4 }}>
          <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
            <Text variant="heading" numberOfLines={1} style={{ flex: 1 }}>{trip.name}</Text>
            <StickerChip label={status.countdown ?? status.label} colours={statusSticker(status.kind, t)} tilt={3} />
          </Row>
          <Text variant="caption" muted numberOfLines={1}>
            {[trip.destination, dates, trip.organizer_id === me ? 'You organize' : null].filter(Boolean).join(' · ') || `${trip.base_currency} trip`}
          </Text>
          <Row gap={space.sm}>
            <AvatarStack people={people(trip)} total={count} size={24} />
            {status.kind === 'completed' ? (
              stats && Number(stats.spent_base_minor) > 0 ? (
                <Text variant="caption" faint>{formatMoney(Number(stats.spent_base_minor), trip.base_currency)} spent together</Text>
              ) : null
            ) : (
              <View style={{ flex: 1, gap: 2 }}>
                <ProgressBar value={progress.percent} height={6} label={`Planning ${progress.percent}%`} />
                <Text variant="caption" faint style={{ fontSize: 11 }}>Planning {progress.percent}%</Text>
              </View>
            )}
          </Row>
        </View>
      </Row>
    </Card>
  );
}

function Onboarding() {
  const t = useTheme();
  const paper = paperOf(t);
  const [art, setArt] = useState(0);
  const steps: { icon: IconName; title: string; body: string; color: string; soft: string }[] = [
    { icon: 'trip', title: 'Start a trip', body: 'Name it something legendary, then pick the dates and currency.', color: t.primary, soft: t.primarySoft },
    { icon: 'personAdd', title: 'Invite your friends', body: 'Drop one link in the group chat, on WhatsApp or by text.', color: t.coralText, soft: t.coralSoft },
    { icon: 'map', title: 'Plan, share and split', body: 'A live map, a shared plan and bills split fair and square.', color: t.yellowText, soft: t.yellowSoft },
  ];
  return (
    <Card raised style={{ padding: 0, gap: 0, overflow: 'hidden' }} testID="onboarding">
      {/* A pile of postcards from trips you could take, on the dotted paper. */}
      <View
        onLayout={(e) => setArt(Math.min(e.nativeEvent.layout.width - 2 * space.lg, 420))}
        style={{ backgroundColor: paper.bg, padding: space.lg, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: paper.line }}>
        <PaperDots color={paper.dot} id="onboarding-dots" />
        {art > 0 ? <PostcardCollage width={art} testID="home-postcards" /> : null}
      </View>
      <View style={{ padding: space.lg, gap: space.lg }}>
        <View style={{ gap: 4 }}>
          <Text variant="title" style={{ fontSize: 24, lineHeight: 30, paddingBottom: 4 }}>
            Your first <Text variant="title" style={[{ fontSize: 24, lineHeight: 30 }, squiggle(t.coral, 6, 3)]}>adventure</Text> starts here
          </Text>
          <Text muted>Plans, maps, votes and money in one place. Goodbye, 300-message group chat.</Text>
        </View>
        {steps.map((s, i) => (
          <Row key={s.title} gap={space.md} align="flex-start">
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: s.soft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={s.icon} size={20} color={s.color} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Row gap={space.sm}>
                <StickerChip label={`Step ${i + 1}`} colours={STEP_STICKERS[i]} tilt={STEP_STICKERS[i].tilt} />
                <Text variant="label" style={{ flexShrink: 1 }}>{s.title}</Text>
              </Row>
              <Text variant="caption" muted>{s.body}</Text>
            </View>
          </Row>
        ))}
        <Button title="Create your first trip" icon="add" onPress={() => router.push('/trips/new')} testID="new-trip" />
        <Row>
          <Button title="Join with a code" kind="secondary" small onPress={() => router.push('/join')} style={{ flex: 1 }} testID="join-trip-code" />
          <Button title="Explore ideas" kind="secondary" small onPress={() => router.push('/explore')} style={{ flex: 1 }} />
        </Row>
      </View>
    </Card>
  );
}
