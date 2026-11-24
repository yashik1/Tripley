/**
 * For the Tripley team: the payments milestone (groups on a real trip), a few
 * counts, and the feedback people sent. Admins are added in SQL (see
 * migration 20261206000000_feedback_admin); everyone else sees nothing here.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';

import { ProgressBar } from '@/components/Travel';
import { Banner, Button, Card, EmptyState, LoadError, Loading, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { adminFeedback, adminOverview, feedbackScreenshotUrl, isAppAdmin } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { feedbackMeta, milestoneProgress, type FeedbackItem } from '@/lib/feedback';
import { radius, space, useTheme } from '@/theme';

const PAGE = 30;

function Stat({ label, value, testID }: { label: string; value: number; testID?: string }) {
  return (
    <Card style={{ flex: 1 }}>
      <Text variant="title" testID={testID}>
        {String(value)}
      </Text>
      <Text variant="caption" muted>
        {label}
      </Text>
    </Card>
  );
}

function FeedbackCard({ f }: { f: FeedbackItem }) {
  const [shot, setShot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const meta = feedbackMeta(f);
  return (
    <Card testID={`feedback-${f.id}`}>
      <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
        <Text variant="label">{f.sender}</Text>
        <Text variant="caption" muted>
          {new Date(f.created_at).toLocaleString()}
        </Text>
      </Row>
      <Text>{f.message}</Text>
      {meta ? (
        <Text variant="caption" muted>
          {meta}
        </Text>
      ) : null}
      {f.screenshot_path && !shot ? (
        <Button
          title="Show the screenshot"
          icon="photo"
          kind="secondary"
          small
          onPress={async () => {
            setError(null);
            const url = await feedbackScreenshotUrl(f.screenshot_path!);
            if (url) setShot(url);
            else setError('The screenshot isn’t available.');
          }}
        />
      ) : null}
      {shot ? (
        <View style={{ borderRadius: radius.md, overflow: 'hidden' }}>
          <Image source={{ uri: shot }} style={{ width: '100%', height: 320 }} contentFit="contain" accessibilityLabel={`Screenshot from ${f.sender}`} />
        </View>
      ) : null}
      {error ? (
        <Text variant="caption" muted>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

export default function Admin() {
  const t = useTheme();
  const admin = useQuery({ queryKey: ['is-app-admin'], queryFn: isAppAdmin, staleTime: 5 * 60_000 });
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: adminOverview, enabled: admin.data === true, staleTime: 60_000 });
  const feedback = useInfiniteQuery({
    queryKey: ['admin-feedback'],
    queryFn: ({ pageParam }) => adminFeedback(pageParam, PAGE),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].created_at : undefined),
    enabled: admin.data === true,
  });

  if (admin.error && admin.data === undefined) return <LoadError what="the admin page" error={admin.error} onRetry={() => void admin.refetch()} />;
  if (admin.isLoading) return <Loading />;
  if (admin.data !== true) {
    return (
      <Screen>
        <EmptyState icon="settings" title="Only for the Tripley team" body={admin.error ? errorMessage(admin.error) : 'This page isn’t part of your account.'} />
      </Screen>
    );
  }

  const o = overview.data;
  const progress = o ? milestoneProgress(o) : null;
  const items = feedback.data?.pages.flat() ?? [];

  return (
    <Screen>
      <Stack gap={space.sm}>
        <SectionTitle>Payments milestone</SectionTitle>
        <Card>
          {o && progress ? (
            <>
              <Text variant="heading" testID="admin-milestone">
                {progress.label}
              </Text>
              <ProgressBar value={progress.percent} label={progress.label} />
              <Text variant="caption" muted>
                A real trip has started, has 3 or more people, and 5 or more bills or plan stops on its days. Trips you’re on don’t count
                {o.real_trips_with_admins ? ` (${o.real_trips_with_admins} more like that).` : '.'}
              </Text>
            </>
          ) : overview.error ? (
            <Banner tone="danger">{errorMessage(overview.error)}</Banner>
          ) : (
            <Text muted>Counting…</Text>
          )}
        </Card>
      </Stack>

      {o ? (
        <Row gap={space.sm}>
          <Stat label="People" value={o.people} testID="admin-people" />
          <Stat label="Trips" value={o.trips} testID="admin-trips" />
          <Stat label="Feedback this week" value={o.feedback_week} testID="admin-feedback-week" />
        </Row>
      ) : null}

      <Stack gap={space.sm}>
        <SectionTitle>Feedback</SectionTitle>
        {feedback.isLoading ? <Text muted>Loading…</Text> : null}
        {feedback.error ? <Banner tone="danger">{errorMessage(feedback.error)}</Banner> : null}
        {!feedback.isLoading && !items.length && !feedback.error ? (
          <Text muted style={{ color: t.textMuted }}>
            No feedback yet.
          </Text>
        ) : null}
        {items.map((f) => (
          <FeedbackCard key={f.id} f={f} />
        ))}
        {feedback.hasNextPage ? (
          <Button title="Show older" kind="secondary" small loading={feedback.isFetchingNextPage} onPress={() => feedback.fetchNextPage()} />
        ) : null}
      </Stack>
    </Screen>
  );
}
