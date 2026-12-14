/**
 * The shared plan: Today / Day 1 / Day 2…, each day's stops in order, who's
 * going, and a warning when two stops overlap. Today's stops show as done,
 * on now or next (in the trip's time zone), with free time between stops.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { TripCalendarButton } from '@/components/CalendarLink';
import { PlanSwitch } from '@/components/GroupDecisions';
import { Icon } from '@/components/Icon';
import { RouteCard } from '@/components/RouteCard';
import { Banner, Button, Card, EmptyState, QueryError, Row, Screen, Stack, Text } from '@/components/ui';
import { setRsvp } from '@/lib/api';
import { formatMoney } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { formatDate, todayISO } from '@/lib/format';
import { defaultDay, findConflicts, planDays, RSVP_OPTIONS, rsvpSummary, stopKindInfo, timeRange } from '@/lib/itinerary';
import { discardQueuedStop, usePlanOutbox } from '@/lib/plan-outbox';
import { paperOf, STICKERS } from '@/lib/postcard-colours';
import { keys, useItinerary, usePlaces, useRsvps } from '@/lib/queries';
import { dayTimeline, formatMinutes, localNow, type TimelineEntry } from '@/lib/timeline';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import type { ItineraryItem, RsvpStatus } from '@/lib/types';
import { radius, space, useTheme } from '@/theme';

export default function PlanTab() {
  const id = useTripId();
  const t = useTheme();
  const paper = paperOf(t);
  const qc = useQueryClient();
  const { trip, me, active, isOrganizer } = useTripData(id);
  const itinerary = useItinerary(id);
  const places = usePlaces(id);
  const rsvps = useRsvps(id);
  const items = useMemo(() => itinerary.data ?? [], [itinerary.data]);
  const today = todayISO();
  const days = useMemo(() => planDays(trip ?? { starts_on: null, ends_on: null }, items, today), [trip, items, today]);
  const [day, setDay] = useState<string | null>(null);
  const selected = day && days.some((d) => d.day === day) ? day : defaultDay(days, today);
  const [error, setError] = useState<string | null>(null);

  const dayItems = items.filter((i) => i.day === selected);
  const waiting = usePlanOutbox(me, id).filter((q) => q.input.day === selected);
  const conflicts = useMemo(() => findConflicts(items), [items]);
  const label = days.find((d) => d.day === selected)?.label ?? '';
  // The clock, for done / now / next: checked every minute.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const timeline = dayTimeline(dayItems, selected, localNow(trip?.timezone, now));

  const answer = async (item: ItineraryItem, status: RsvpStatus, current: RsvpStatus | null) => {
    setError(null);
    try {
      await setRsvp(item.id, current === status ? null : status);
      await qc.invalidateQueries({ queryKey: keys.rsvps(id) });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={itinerary.isRefetching}
          onRefresh={() => {
            itinerary.refetch();
            rsvps.refetch();
          }}
        />
      }
      footer={
        active ? (
          <Button
            title={`Add to ${label === 'Today' ? 'today' : label || 'the plan'}`}
            icon="add"
            testID="add-stop"
            onPress={() => router.push({ pathname: '/trip/[id]/plan/new', params: { id, day: selected } })}
          />
        ) : undefined
      }>
      <PlanSwitch tripId={id} value="plan" />
      <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
        {active && trip?.starts_on && trip.ends_on ? (
          <Button title="Draft the plan with AI" icon="sparkles" kind="ghost" small onPress={() => router.push(`/trip/${id}/plan/draft`)} testID="plan-draft" />
        ) : null}
        <Button title="Ask about this trip" icon="comment" kind="ghost" small onPress={() => router.push(`/trip/${id}/ask`)} testID="ask-trip" />
      </Row>
      {trip?.starts_on ? <TripCalendarButton tripId={id} /> : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        // Room around the days so the chosen one's tilt and shadow aren't clipped.
        style={{ flexGrow: 0, marginHorizontal: -space.md, marginVertical: -space.xs }}
        contentContainerStyle={{ gap: space.sm, paddingVertical: space.md, paddingHorizontal: space.md, alignItems: 'flex-start' }}>
        {days.map((d) => {
          const on = d.day === selected;
          return (
            <Pressable
              key={d.day}
              testID={`plan-day-${d.day}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${d.label}, ${formatDate(d.day)}, ${d.count} ${d.count === 1 ? 'stop' : 'stops'}`}
              onPress={() => {
                setDay(d.day);
                setError(null);
              }}
              // Each day is a ticket; the one you're looking at is a sunny sticker, stuck on at a slant.
              style={{
                minWidth: 76,
                paddingVertical: space.sm,
                paddingHorizontal: space.md,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: on ? STICKERS.sunshine.bg : paper.line,
                backgroundColor: on ? STICKERS.sunshine.bg : t.surface,
                boxShadow: on ? '0px 4px 12px rgba(14,19,24,0.14)' : undefined,
                transform: [{ rotate: on ? '-3deg' : '0deg' }],
                alignItems: 'center',
              }}>
              <Text variant="label" color={on ? STICKERS.sunshine.fg : t.text}>{d.label}</Text>
              <Text variant="caption" color={on ? STICKERS.sunshine.fg : t.textMuted}>{formatDate(d.day)}</Text>
              <Text variant="caption" color={on ? STICKERS.sunshine.fg : t.textFaint} style={{ fontSize: 11 }}>
                {d.count ? `${d.count} ${d.count === 1 ? 'stop' : 'stops'}` : 'free'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {!active ? (
        <Banner tone="info" icon="calendar">That’s a wrap! The plan is read-only now.</Banner>
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}

      {waiting.map((q) => (
        <Card key={q.clientId} testID={`stop-waiting-${q.input.title}`}>
          <Row gap={space.sm}>
            <Icon name="cloudOff" size={18} color={t.textMuted} />
            <View style={{ flex: 1 }}>
              <Text variant="label">{q.input.title}</Text>
              <Text variant="caption" muted>
                {q.error ? `Couldn’t add it: ${q.error}` : `${timeRange(q.input) ?? 'Any time'} · Waiting for a connection to add it`}
              </Text>
            </View>
            {q.error ? <Button title="Remove" kind="ghost" small onPress={() => discardQueuedStop(q.clientId)} /> : null}
          </Row>
        </Card>
      ))}
      <QueryError what="the plan" query={itinerary} />
      {itinerary.isLoading || (itinerary.error && !itinerary.data) ? null : dayItems.length === 0 && waiting.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={items.length === 0 ? 'Plan the trip together' : `Nothing planned for ${label === 'Today' ? 'today' : label}`}
          body={
            items.length === 0
              ? 'Add the museum slot, the dinner booking or the train. Everyone sees the plan, says if they’re coming, and gets directions in a tap.'
              : 'Add a stop, or call it a lazy day.'
          }
        />
      ) : (
        <Stack gap={space.sm}>
          <RouteCard
            key={selected}
            tripId={id}
            day={selected}
            dayLabel={label}
            items={dayItems}
            places={places.data ?? []}
            me={me}
            isOrganizer={isOrganizer}
            active={active}
          />
          {dayItems.map((item) => {
            const r = rsvpSummary(rsvps.data ?? [], item.id, me);
            const clash = conflicts.get(item.id);
            const time = timeRange(item);
            const tl = timeline.get(item.id);
            return (
              <Fragment key={item.id}>
                {tl?.freeBefore ? (
                  <View testID={`free-before-${item.title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.sm }}>
                    <Icon name="clock" size={14} color={t.textFaint} />
                    <Text variant="caption" faint>{`${formatMinutes(tl.freeBefore)} free`}</Text>
                  </View>
                ) : null}
                <Card
                  onPress={() => router.push({ pathname: '/trip/[id]/plan/[itemId]', params: { id, itemId: item.id } })}
                  style={tl?.state === 'done' ? { opacity: 0.6 } : tl?.state === 'now' ? { borderColor: t.primary } : undefined}>
                  <View testID={`stop-${item.title}`} style={{ gap: space.xs }}>
                    {tl?.state ? <StopStateBadge entry={tl} testID={`stop-state-${item.title}`} /> : null}
                    <Row gap={space.md} align="flex-start">
                      <View style={{ width: 58 }}>
                        <Text variant="label" color={time ? t.primary : t.textFaint}>{time ? time.split(' – ')[0] : 'Any time'}</Text>
                        {item.ends_at ? <Text variant="caption" faint>to {time!.split(' – ')[1]}</Text> : null}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="heading" numberOfLines={2}>
                          {stopKindInfo(item.kind) ? `${stopKindInfo(item.kind)!.emoji} ` : ''}
                          {item.title}
                        </Text>
                        {item.place_name || item.address ? (
                          <Row gap={4} align="center">
                            <Icon name="location" size={14} color={t.textMuted} />
                            <Text variant="caption" muted numberOfLines={1} style={{ flex: 1 }}>
                              {item.place_name ?? item.address}
                            </Text>
                          </Row>
                        ) : null}
                        {item.cost_minor != null && item.cost_currency ? (
                          <Text variant="caption" muted testID={`plan-cost-${item.title}`}>
                            {formatMoney(item.cost_minor, item.cost_currency)} each{item.url ? ' · 🔗 link' : ''}
                          </Text>
                        ) : item.url ? (
                          <Text variant="caption" muted>🔗 link</Text>
                        ) : null}
                        <Text variant="caption" faint>
                          {r.going.length ? `${r.going.length} going` : 'Waiting on the first “I’m in”'}
                          {r.maybe.length ? ` · ${r.maybe.length} maybe` : ''}
                        </Text>
                      </View>
                    </Row>
                    {clash ? (
                      <Row gap={6} align="center" style={{ backgroundColor: t.warningSoft, borderRadius: radius.sm, padding: space.xs }}>
                        <Icon name="calendar" size={14} color={t.warning} />
                        <Text variant="caption" color={t.warning} style={{ flex: 1 }} testID="stop-clash">
                          Overlaps with {clash.join(', ')}
                        </Text>
                      </Row>
                    ) : null}
                    {active ? (
                      <Row gap={space.xs}>
                        {RSVP_OPTIONS.map((o) => {
                          const on = r.mine === o.value;
                          return (
                            <Pressable
                              key={o.value}
                              testID={`rsvp-${o.value}`}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                              accessibilityLabel={`${o.label} to ${item.title}`}
                              onPress={() => answer(item, o.value, r.mine)}
                              style={{
                                flex: 1,
                                minHeight: 36,
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: radius.sm,
                                borderWidth: 1,
                                borderColor: on ? t.primary : t.border,
                                backgroundColor: on ? t.primarySoft : t.surface,
                              }}>
                              <Text variant="caption" color={on ? t.primary : t.textMuted} style={{ fontWeight: on ? '700' : '500' }}>
                                {o.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </Row>
                    ) : null}
                  </View>
                </Card>
              </Fragment>
            );
          })}
        </Stack>
      )}
    </Screen>
  );
}

/** "On now", "Next · in 40 min" or "Done", above a stop on today's plan. */
function StopStateBadge({ entry, testID }: { entry: TimelineEntry; testID: string }) {
  const t = useTheme();
  const look =
    entry.state === 'now'
      ? { text: 'On now', color: t.primaryText, bg: t.primary }
      : entry.state === 'next'
        ? { text: `Next · in ${formatMinutes(entry.startsIn ?? 0)}`, color: t.primary, bg: t.primarySoft }
        : { text: '✓ Done', color: t.textMuted, bg: t.surfaceAlt };
  return (
    <View testID={testID} style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: look.bg }}>
      <Text variant="caption" color={look.color} style={{ fontWeight: '700' }}>{look.text}</Text>
    </View>
  );
}
