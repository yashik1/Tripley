/**
 * A trip at a glance: the destination header, who's coming, what the trip is
 * waiting on from you ("Needs you"), quick actions and parts that suit where
 * the trip is (planning, coming up, on now, over: src/lib/attention.ts), and
 * a summary of every part of the trip with a way into each. In the postcards
 * look: the cover is a photo print stamped with where you're going.
 */
import { router, type Href } from 'expo-router';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { PrintFrame, Stamp, StickerChip, stickerTilt } from '@/components/PostcardArt';
import { AvatarStack, ProgressBar, QuickAction, StatusPill, TripCover } from '@/components/Travel';
import { cityOf } from '@/components/TripHero';
import { Banner, Button, Card, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { tripPlacePhoto } from '@/lib/place-photo';
import { toSettlementRows } from '@/lib/api';
import { usePlacePhotoLookup } from '@/lib/place-photo-lookup';
import { useTripTimeZoneFill } from '@/lib/use-trip-timezone';
import { summarizeForUser, computePairBalances } from '@/lib/balances';
import { formatMoney } from '@/lib/currency';
import { firstName, formatDate, formatDateRange, todayISO } from '@/lib/format';
import { rsvpSummary, timeRange } from '@/lib/itinerary';
import { useAvailability, useBookings, useStays, useChallenges, useFeed, useItinerary, usePlaces, usePolls, useRsvps, useSettlements, useShareRows, useSuggestions, useTasks, useTripOverview } from '@/lib/queries';
import { packingStep, progress as taskProgress } from '@/lib/preparation';
import { pollIsOpen } from '@/lib/group-decisions';
import { sortBookings } from '@/lib/documents';
import { ActivityRow } from '@/components/ActivityRow';
import { NeedsYou } from '@/components/NeedsYou';
import { attentionItems, overviewLayout, type OverviewSection, type QuickActionKey } from '@/lib/attention';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { statusSticker, STICKERS } from '@/lib/postcard-colours';
import { planningSteps, tripStatus } from '@/lib/trip-status';
import { radius, space, tints, useTheme } from '@/theme';

export default function TripOverview() {
  const id = useTripId();
  const t = useTheme();
  const { trip, members, me, isOrganizer, active, refetch } = useTripData(id);
  const overview = useTripOverview();
  const itinerary = useItinerary(id);
  const rsvps = useRsvps(id);
  const places = usePlaces(id);
  const shares = useShareRows(id);
  const settlements = useSettlements(id);
  const today = todayISO();
  const stats = overview.data?.[id];
  const feed = useFeed(id);
  const ideas = useSuggestions(id);
  const tasks = useTasks(id);
  const challenges = useChallenges(id);
  const packing = taskProgress((tasks.data ?? []).filter((x) => x.kind === 'packing'));
  const groupTasks = taskProgress((tasks.data ?? []).filter((x) => x.kind === 'group'));
  const polls = usePolls(id);
  const availability = useAvailability(id);
  const stays = useStays(id);
  const bookings = useBookings(id);
  const nextBooking = sortBookings((bookings.data ?? []).filter((b) => b.start_day && b.start_day >= todayISO()))[0];
  const myBedMissing = (stays.data?.stays ?? []).some(
    (s) => (stays.data?.rooms ?? []).some((r) => r.stay_id === s.id) && !(stays.data?.guests ?? []).some((g) => g.stay_id === s.id && g.user_id === me),
  );
  const [welcomeHidden, setWelcomeHidden] = useState(false);
  // When this screen opened, for "did you just join?".
  const [openedAt] = useState(() => Date.now());
  const latest = (feed.data?.pages[0] ?? []).slice(0, 3);

  const base = trip?.base_currency ?? 'USD';
  const spent = (shares.data ?? []).reduce((a, s) => a + s.amountBaseMinor, 0);
  const myNet = useMemo(
    () => summarizeForUser(computePairBalances(shares.data ?? [], toSettlementRows(settlements.data ?? [])), me).netMinor,
    [shares.data, settlements.data, me],
  );
  const upcoming = (itinerary.data ?? []).filter((i) => i.day >= today).slice(0, 3);

  // A trip without a photo for its destination: the organizer's device looks one up.
  usePlacePhotoLookup(trip, isOrganizer);
  useTripTimeZoneFill(trip, isOrganizer);

  if (!trip) return <Screen>{null}</Screen>;
  const status = tripStatus(trip, today);
  // Live trip data wins over the dashboard summary, which may be a moment old.
  const progress = planningSteps(trip, {
    ...stats,
    members: members.length || Number(stats?.members ?? 1),
    stops: itinerary.data?.length ?? Number(stats?.stops ?? 0),
    stay_pinned: places.data ? places.data.some((p) => p.kind === 'stay') : !!stats?.stay_pinned,
  }, [packingStep(packing.total ? { packing_total: packing.total, packing_done: packing.done } : stats)]);
  const fixStep: Record<string, () => void> = {
    dates: () => router.push(`/trip/${id}/settings`),
    friends: () => router.push(`/trip/${id}/invite`),
    stay: () => router.push(`/trip/${id}/map`),
    plan: () => router.push(`/trip/${id}/plan/new`),
    packing: () => router.push(`/trip/${id}/prepare`),
    cover: () => router.push(`/trip/${id}/settings`),
  };
  const dates = formatDateRange(trip.starts_on, trip.ends_on);
  const layout = overviewLayout(status.kind, { active, pickingDates: !!trip.date_window_start && !trip.starts_on });
  type Tone = 'primary' | 'coral' | 'yellow' | 'sky';
  // The sticker colours, in the order tints() gives them.
  const tone = (x: Tone) => tints(t)[['primary', 'coral', 'yellow', 'sky'].indexOf(x)];
  const city = cityOf(trip.destination);
  // The quick actions each phase offers (overviewLayout picks which).
  const actions: Record<QuickActionKey, { icon: IconName; label: string; tone: Tone; href: Href; testID: string }> = {
    plan: { icon: 'calendar', label: 'Add a plan', tone: 'primary', href: `/trip/${id}/plan/new`, testID: 'overview-add-plan' },
    bill: { icon: 'bills', label: 'Add a bill', tone: 'coral', href: `/trip/${id}/bill/new`, testID: 'overview-add-bill' },
    pin: { icon: 'pin', label: 'Pin a place', tone: 'yellow', href: `/trip/${id}/map`, testID: 'overview-pin' },
    invite: { icon: 'personAdd', label: 'Invite', tone: 'sky', href: `/trip/${id}/invite`, testID: 'overview-invite' },
    dates: { icon: 'calendar', label: 'Pick dates', tone: 'primary', href: `/trip/${id}/dates`, testID: 'overview-dates' },
    prepare: { icon: 'checklist', label: 'Packing list', tone: 'yellow', href: `/trip/${id}/prepare`, testID: 'overview-packing' },
    post: { icon: 'camera', label: 'Post a photo', tone: 'primary', href: `/trip/${id}/post/new`, testID: 'overview-post' },
    whos_where: { icon: 'map', label: 'Who’s where', tone: 'sky', href: `/trip/${id}/map`, testID: 'overview-whos-where' },
    safety: { icon: 'shield', label: 'Check in', tone: 'yellow', href: `/trip/${id}/safety`, testID: 'overview-check-in' },
    settle: { icon: 'wallet', label: 'Settle up', tone: 'primary', href: `/trip/${id}/balances`, testID: 'overview-settle' },
    memories: { icon: 'photo', label: 'Memories', tone: 'yellow', href: `/trip/${id}/memories`, testID: 'overview-recap' },
    share: { icon: 'share', label: 'Share the trip', tone: 'sky', href: `/trip/${id}/share`, testID: 'overview-share-action' },
  };
  // What the trip is waiting on from you. "Pick your dates" has its own card above, with the group's answers.
  const needs = attentionItems({
    tripId: id,
    me,
    today,
    now: openedAt,
    phase: status.kind,
    active,
    trip,
    polls: polls.data ?? [],
    items: itinerary.data ?? [],
    rsvps: rsvps.data ?? [],
    availability: availability.data ?? [],
    bookings: bookings.data ?? [],
    settlements: settlements.data ?? [],
    tasks: tasks.data ?? [],
    bedMissing: myBedMissing,
    myNetMinor: myNet,
    nameOf: (userId) => firstName(members.find((m) => m.user_id === userId)?.profile.display_name || 'Friend'),
  }).filter((x) => x.kind !== 'dates');
  // Each part of the overview, shown in the order that suits the trip's phase (overviewLayout).
  const sections: Record<OverviewSection, ReactNode> = {
    // What's next
    next: (
      <Stack gap={space.sm}>
        <SectionTitle>What’s next</SectionTitle>
        {upcoming.length === 0 ? (
          <Card onPress={active ? () => router.push(`/trip/${id}/plan/new`) : undefined}>
            <Row gap={space.md}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.skySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="idea" size={20} color={t.sky} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="label">{active ? 'The plan’s a blank page' : 'That’s a wrap!'}</Text>
                <Text variant="caption" muted>{active ? 'Add a museum slot, a dinner booking or a sneaky day trip.' : 'Relive the plan and the photos.'}</Text>
              </View>
            </Row>
          </Card>
        ) : (
          upcoming.map((item) => {
            const r = rsvpSummary(rsvps.data ?? [], item.id, me);
            return (
              <Card key={item.id} onPress={() => router.push({ pathname: '/trip/[id]/plan/[itemId]', params: { id, itemId: item.id } })}>
                <Row gap={space.md}>
                  {/* The day, as a little sticker. */}
                  <View style={{ width: 60, alignItems: 'center', backgroundColor: STICKERS.sunshine.bg, borderRadius: 10, paddingVertical: 6, boxShadow: '0px 3px 8px rgba(14,19,24,0.12)', transform: [{ rotate: '-3deg' }] }}>
                    <Text variant="caption" color={STICKERS.sunshine.fg} style={{ fontWeight: '700' }}>{item.day === today ? 'Today' : formatDate(item.day)}</Text>
                    <Text variant="caption" color={STICKERS.sunshine.fg}>{timeRange(item)?.split(' – ')[0] ?? 'Any time'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="label" numberOfLines={1}>{item.title}</Text>
                    <Text variant="caption" muted numberOfLines={1}>
                      {[item.place_name, r.going.length ? `${r.going.length} going` : null, r.mine ? null : 'Are you in?'].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Icon name="chevron" size={16} color={t.textFaint} />
                </Row>
              </Card>
            );
          })
        )}
      </Stack>
    ),
    // During or after the trip: the recap
    memories: (
      <Card onPress={() => router.push(`/trip/${id}/memories`)} accessibilityLabel="Trip memories" testID="overview-memories" style={{ backgroundColor: t.yellowSoft, borderColor: t.yellowSoft }}>
        <Row gap={space.md}>
          <Text style={{ fontSize: 28 }}>📖</Text>
          <View style={{ flex: 1 }}>
            <Text variant="label" color={t.yellowText}>{status.kind === 'completed' ? 'Trip memories' : 'The trip so far'}</Text>
            <Text variant="caption" muted>The photos, the highlights and the big decisions, ready to show off.</Text>
          </View>
          <Icon name="chevron" size={16} color={t.textFaint} />
        </Row>
      </Card>

    ),
    // Countdown and preparation
    prepare: (
      <Card onPress={() => router.push(`/trip/${id}/prepare`)} accessibilityLabel="Get ready: packing list and group tasks" testID="overview-prepare">
        <Row gap={space.md}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.coralSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="checklist" size={22} color={t.coralText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="label">
              {status.kind === 'upcoming' && status.daysToGo ? `${status.daysToGo} ${status.daysToGo === 1 ? 'day' : 'days'} to go: get ready` : 'Get ready'}
            </Text>
            <Text variant="caption" muted>
              {packing.total ? `Packing ${packing.done}/${packing.total}` : 'Start your packing list (socks first)'}
              {groupTasks.total ? ` · Group tasks ${groupTasks.done}/${groupTasks.total}` : ''}
            </Text>
          </View>
          <Icon name="chevron" size={16} color={t.textFaint} />
        </Row>
      </Card>

    ),
    // Safety: emergency numbers, check-ins, your safety card
    safety: (
      <Card onPress={() => router.push(`/trip/${id}/safety`)} accessibilityLabel="Safety: emergency numbers and check-ins" testID="overview-safety">
        <Row gap={space.md}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.skySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="shield" size={22} color={t.sky} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="label">Safety</Text>
            <Text variant="caption" muted>Emergency numbers, “Everyone OK?” check-ins, your insurance and contact</Text>
          </View>
          <Icon name="chevron" size={16} color={t.textFaint} />
        </Row>
      </Card>

    ),
    // Share on social media: a public link and a card, showing only what you pick
    share: (
      <Card onPress={() => router.push(`/trip/${id}/share`)} accessibilityLabel="Share this trip on social media" testID="overview-share">
        <Row gap={space.md}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.coralSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="share" size={22} color={t.coralText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="label">Share this trip</Text>
            <Text variant="caption" muted>Show it off on Instagram or anywhere else. You pick what’s shown.</Text>
          </View>
          <Icon name="chevron" size={16} color={t.textFaint} />
        </Row>
      </Card>
    ),
    // Planning progress
    progress: (
      <Card testID="planning-progress">
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="heading">Trip prep</Text>
          <Text variant="heading" color={t.primary}>{progress.percent}%</Text>
        </Row>
        <ProgressBar value={progress.percent} label={`Trip prep: ${progress.done} of ${progress.steps.length} sorted`} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {progress.steps.map((s) => (
            <Pressable
              key={s.key}
              disabled={s.done || !fixStep[s.key] || (!isOrganizer && (s.key === 'dates' || s.key === 'cover'))}
              onPress={fixStep[s.key]}
              accessibilityRole="button"
              accessibilityState={{ checked: s.done }}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill,
                backgroundColor: s.done ? t.primarySoft : t.surface, borderWidth: 1, borderColor: s.done ? t.primarySoft : t.border,
              }}>
              <Text variant="caption" color={s.done ? t.primary : t.textMuted} style={{ fontWeight: '600' }}>
                {s.done ? '✓ ' : '○ '}
                {s.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>

    ),
  };

  return (
    <Screen
      // The trip's photo shows through at the top, around the cover.
      backdropReveal={230}
      refreshControl={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            refetch();
            overview.refetch();
            itinerary.refetch();
          }}
        />
      }>
      {/* Header */}
      <View testID="trip-overview" style={{ gap: space.md }}>
        {/* The cover as a photo print, stamped with where the trip goes. */}
        <View style={{ paddingTop: city ? 12 : 0 }}>
          <PrintFrame tilt={-1} pad={8}>
            <TripCover seed={trip.id} path={trip.cover_path} theme={trip.theme} place={tripPlacePhoto(trip)} height={190} rounded={3}>
              {status.countdown ? (
                <View style={{ position: 'absolute', top: space.md, left: space.md }}>
                  <StickerChip label={`${status.kind === 'upcoming' ? '✈️ ' : '📍 '}${status.countdown}`} colours={statusSticker(status.kind, t)} tilt={-4} size={14} />
                </View>
              ) : null}
              {isOrganizer && !trip.cover_path && active ? (
                <Pressable
                  onPress={() => router.push(`/trip/${id}/settings`)}
                  accessibilityRole="button"
                  style={{ position: 'absolute', right: space.md, bottom: space.md, backgroundColor: t.surface, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <Icon name="camera" size={16} color={t.text} />
                  <Text variant="caption" style={{ fontWeight: '600' }}>Add a cover photo</Text>
                </Pressable>
              ) : null}
            </TripCover>
          </PrintFrame>
          {city ? <Stamp title={city} subtitle={dates} style={{ position: 'absolute', top: 0, right: 2 }} /> : null}
        </View>
        <View style={{ gap: 6 }}>
          <StatusPill kind={status.kind} label={status.label} />
          <Text variant="title" numberOfLines={2}>{trip.name}</Text>
          <Text muted>{[trip.destination, dates ?? 'No dates yet', `Money in ${base}`].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>

      {/* Just joined: the two most useful first steps, and what's shared. */}
      {(() => {
        const mine = members.find((m) => m.user_id === me);
        const fresh = !!mine && !isOrganizer && active && openedAt - Date.parse(mine.joined_at) < 30 * 60_000;
        if (!fresh || welcomeHidden) return null;
        return (
          <Card raised testID="welcome-joined">
            <Text variant="heading">{`You’re in! Welcome to ${trip.name}`}</Text>
            <Text variant="caption" muted>
              Your location is shared only with the people on this trip, and only while it’s on. Pause it any time from the map.
            </Text>
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              <Button title="See who’s where" icon="map" small onPress={() => router.push(`/trip/${id}/map`)} testID="welcome-map" />
              <Button title="Add a bill" icon="bills" small kind="secondary" onPress={() => router.push(`/trip/${id}/bill/new`)} testID="welcome-bill" />
              <Button title="Got it" small kind="ghost" onPress={() => setWelcomeHidden(true)} />
            </Row>
          </Card>
        );
      })()}

      {/* Dates still to agree */}
      {trip.date_window_start && !trip.starts_on && active ? (
        <Card onPress={() => router.push(`/trip/${id}/dates`)} accessibilityLabel="Pick the days you can go" testID="dates-card">
          <Row gap={space.md}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="calendar" size={20} color={t.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="label">
                {(availability.data ?? []).some((a) => a.user_id === me) ? 'See which dates work' : 'When can you go? Tick your days'}
              </Text>
              <Text variant="caption" muted>
                {`${new Set((availability.data ?? []).map((a) => a.user_id)).size} of ${members.length} have answered`}
              </Text>
            </View>
          </Row>
        </Card>
      ) : null}

      {/* Group */}
      <Card onPress={() => router.push(`/trip/${id}/people`)} accessibilityLabel="See everyone on the trip">
        <Row gap={space.md}>
          <AvatarStack people={members.map((m) => ({ id: m.user_id, name: m.profile.display_name || 'Friend', url: m.profile.avatar_url }))} size={34} />
          <View style={{ flex: 1 }}>
            <Text variant="label">{members.length === 1 ? 'Party of one (for now)' : `${members.length} travellers`}</Text>
            <Text variant="caption" muted numberOfLines={1}>{members.map((m) => (m.user_id === me ? 'You' : (m.profile.display_name || 'Friend').split(' ')[0])).join(', ')}</Text>
          </View>
          {active ? (
            <Pressable onPress={() => router.push(`/trip/${id}/invite`)} accessibilityRole="button" accessibilityLabel="Invite friends" hitSlop={8}>
              <Icon name="personAdd" size={22} color={t.primary} />
            </Pressable>
          ) : null}
        </Row>
      </Card>

      {/* What the trip is waiting on from you */}
      <NeedsYou items={needs} />

      {/* Quick actions for this part of the trip */}
      {!active ? <Banner tone="info" icon="calendar">That’s a wrap! This trip has ended, and everything’s still here to look back on and settle up.</Banner> : null}
      {layout.actions.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingVertical: space.xs }} testID={`overview-actions-${status.kind}`}>
          {layout.actions.map((key, i) => {
            const a = actions[key];
            return <QuickAction key={key} icon={a.icon} label={a.label} color={tone(a.tone).fg} soft={tone(a.tone).soft} tilt={stickerTilt(i)} onPress={() => router.push(a.href)} testID={a.testID} />;
          })}
        </View>
      ) : null}

      {layout.sections.map((key) => (
        <Fragment key={key}>{sections[key]}</Fragment>
      ))}

      {/* Latest from the group */}
      {latest.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle action={<Pressable onPress={() => router.push(`/trip/${id}/feed`)} accessibilityRole="link"><Text variant="label" color={t.primary}>Open the feed</Text></Pressable>}>
            Latest from the group
          </SectionTitle>
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            {latest.map((p, i) => <ActivityRow key={p.id} post={p} me={me} first={i === 0} />)}
          </Card>
        </Stack>
      ) : null}

      {/* Every part of the trip */}
      <Stack gap={space.sm}>
        <SectionTitle>Trip HQ</SectionTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SectionTile i={0} icon="calendar" title="Plan" detail={`${itinerary.data?.length ?? stats?.stops ?? 0} plans`} onPress={() => router.push(`/trip/${id}/plan`)} />
          {trip.date_window_start || (!trip.starts_on && isOrganizer && active) ? (
            <SectionTile
              i={1}
              icon="calendar"
              title="Dates"
              detail={trip.starts_on ? dates ?? 'Set' : trip.date_window_start ? 'Picking dates' : 'Find dates that work'}
              onPress={() => router.push(`/trip/${id}/dates`)}
            />
          ) : null}
          <SectionTile
            i={2}
            icon="ticket"
            title="Bookings"
            detail={bookings.data?.length ? `${bookings.data.length} ${bookings.data.length === 1 ? 'booking' : 'bookings'}` : 'Flights, stays, tickets'}
            sub={nextBooking ? `Next: ${nextBooking.title}` : undefined}
            onPress={() => router.push(`/trip/${id}/bookings`)}
          />
          <SectionTile
            i={3}
            icon="bed"
            title="Rooms"
            detail={stays.data?.stays.length ? `${stays.data.stays.length} ${stays.data.stays.length === 1 ? 'stay' : 'stays'}` : 'Who sleeps where'}
            sub={myBedMissing ? 'Pick your bed' : undefined}
            onPress={() => router.push(`/trip/${id}/stays`)}
          />
          <SectionTile i={4} icon="idea" title="Bucket list" detail={`${ideas.data?.length ?? 0} ideas`} onPress={() => router.push(`/trip/${id}/ideas`)} />
          <SectionTile
            i={5}
            icon="poll"
            title="Polls"
            detail={`${(polls.data ?? []).filter((p) => pollIsOpen(p)).length} open`}
            sub={(polls.data ?? []).some((p) => pollIsOpen(p) && !p.poll_votes.some((v) => v.user_id === me)) ? 'Waiting for your vote' : undefined}
            onPress={() => router.push(`/trip/${id}/polls`)}
          />
          <SectionTile
            i={6}
            icon="sparkles"
            title="Trip Fun"
            detail="Scrapbook, passport, hunt, awards & more"
            sub={challenges.data?.length ? `${challenges.data.filter((c) => c.challenge_entries.length).length} of ${challenges.data.length} challenges done` : undefined}
            onPress={() => router.push(`/trip/${id}/fun`)}
          />
          <SectionTile i={7} icon="map" title="Map" detail={`${places.data?.length ?? 0} places pinned`} onPress={() => router.push(`/trip/${id}/map`)} />
          <SectionTile
            i={8}
            icon="wallet"
            title="Money"
            detail={spent ? `${formatMoney(spent, base)} spent` : 'No bills yet (enjoy it)'}
            sub={myNet > 0 ? `You're owed ${formatMoney(myNet, base)}` : myNet < 0 ? `You owe ${formatMoney(-myNet, base)}` : spent ? 'You’re all square' : undefined}
            onPress={() => router.push(`/trip/${id}/bills`)}
          />
          <SectionTile i={9} icon="people" title="People" detail={`${members.length} on the trip`} onPress={() => router.push(`/trip/${id}/people`)} />
          <SectionTile i={10} icon="comment" title="Ask about this trip" detail="What’s still open, and questions for the AI" onPress={() => router.push(`/trip/${id}/ask`)} />
        </View>
      </Stack>
    </Screen>
  );
}

function SectionTile({ i, icon, title, detail, sub, onPress }: { i: number; icon: IconName; title: string; detail: string; sub?: string; onPress: () => void }) {
  const t = useTheme();
  // Each tile gets the next sticker colour, so Trip HQ reads like a board of notes.
  const { fg, soft } = tints(t)[i % 4];
  return (
    <Card onPress={onPress} style={{ flexBasis: 150, flexGrow: 1, gap: 6 }} accessibilityLabel={`${title}: ${detail}${sub ? `, ${sub}` : ''}`}>
      <Row gap={space.sm}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: soft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={16} color={fg} />
        </View>
        <Text variant="label">{title}</Text>
      </Row>
      <Text variant="caption" muted>{detail}</Text>
      {sub ? <Text variant="caption" style={{ fontWeight: '600' }}>{sub}</Text> : null}
    </Card>
  );
}
