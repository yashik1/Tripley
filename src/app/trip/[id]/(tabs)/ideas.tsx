/** The group's bucket list: ideas anyone can suggest and vote on, then add to the plan. */
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView } from 'react-native';

import { DestinationGuide } from '@/components/DestinationGuide';
import { PlanSwitch, SuggestionCard } from '@/components/GroupDecisions';
import { Skeleton } from '@/components/Travel';
import { Button, Card, Chip, EmptyState, QueryError, Screen, Stack, Text } from '@/components/ui';
import { CATEGORIES, rankSuggestions } from '@/lib/group-decisions';
import { useSuggestions } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { themeIdeas, themeInfo } from '@/lib/trip-themes';
import { space } from '@/theme';

export default function Ideas() {
  const id = useTripId();
  const { trip, me, nameOf, isOrganizer, active } = useTripData(id);
  const ideas = useSuggestions(id);
  const [cat, setCat] = useState<string | null>(null);
  const list = rankSuggestions((ideas.data ?? []).filter((s) => !cat || s.category === cat));
  // Starters for the trip's theme that nobody has suggested yet.
  const theme = themeInfo(trip?.theme);
  const starters = active && !ideas.isLoading ? themeIdeas(trip?.theme, (ideas.data ?? []).map((s) => s.name)) : [];
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={ideas.isRefetching} onRefresh={() => { ideas.refetch(); }} />}
      footer={active ? <Button title="Suggest a place or activity" icon="idea" onPress={() => router.push({ pathname: '/trip/[id]/idea/new', params: { id } })} testID="suggest-idea" /> : undefined}>
      <PlanSwitch tripId={id} value="ideas" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.xs }}>
        <Chip label="All" selected={!cat} onPress={() => setCat(null)} />
        {CATEGORIES.map((c) => (
          <Chip key={c.key} label={`${c.emoji} ${c.label}`} selected={cat === c.key} onPress={() => setCat(cat === c.key ? null : c.key)} />
        ))}
      </ScrollView>
      {theme && starters.length ? (
        <Card testID="idea-theme-starters" style={{ gap: space.sm }}>
          <Text variant="label">
            {theme.emoji} Ideas for {theme.phrase}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
            {starters.map((s) => (
              <Chip
                key={s.name}
                label={`＋ ${s.name}`}
                onPress={() => router.push({ pathname: '/trip/[id]/idea/new', params: { id, name: s.name, category: s.category } })}
                testID={`idea-starter-${s.name}`}
              />
            ))}
          </ScrollView>
        </Card>
      ) : null}
      {trip?.destination ? (
        <DestinationGuide tripId={id} destination={trip.destination} existingNames={(ideas.data ?? []).map((s) => s.name)} active={active} />
      ) : null}
      <QueryError what="the ideas" query={ideas} />
      {ideas.isLoading ? (
        <Stack gap={space.sm}>
          <Skeleton height={140} />
          <Skeleton height={140} />
        </Stack>
      ) : list.length === 0 ? (
        <EmptyState
          icon="idea"
          title={cat ? 'Nothing here yet. Be the trendsetter!' : 'Start the bucket list'}
          body="Rooftop bars, secret beaches, that hike someone keeps mentioning: add it. Everyone votes, and the favourites go into the plan."
        />
      ) : (
        <Stack gap={space.sm}>
          <Text variant="caption" muted>Most votes first. Tap 👍 to vote; anyone can add an idea to the plan.</Text>
          {active && (ideas.data ?? []).filter((s) => !s.itinerary_item_id).length >= 2 ? (
            <Button
              title="Can’t decide? Make a poll from these"
              icon="poll"
              kind="secondary"
              small
              onPress={() => router.push({ pathname: '/trip/[id]/poll/new', params: { id, fromIdeas: '1' } })}
              testID="poll-from-ideas"
              style={{ alignSelf: 'flex-start' }}
            />
          ) : null}
          {list.map((s) => (
            <SuggestionCard key={s.id} s={s} me={me} nameOf={nameOf} canModerate={isOrganizer} active={active} />
          ))}
        </Stack>
      )}
    </Screen>
  );
}
