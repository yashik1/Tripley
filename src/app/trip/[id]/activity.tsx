/**
 * The trip's activity log: every bill added, edited or deleted, every payment
 * recorded, confirmed or disputed, and who joined or left. Written by the
 * database, so nobody can change it. Votes aren't in it.
 */
import { RefreshControl, View } from 'react-native';

import { Button, Card, Divider, EmptyState, ListRow, Loading, QueryError, Screen, Text } from '@/components/ui';
import { describeAudit } from '@/lib/audit';
import { timeAgo } from '@/lib/format';
import { useTripAudit } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';

export default function ActivityLog() {
  const id = useTripId();
  const { trip, nameOf, me } = useTripData(id);
  const log = useTripAudit(id);
  const entries = log.data?.pages.flat() ?? [];
  const base = trip?.base_currency ?? 'USD';

  return (
    <Screen refreshControl={<RefreshControl refreshing={log.isRefetching} onRefresh={() => void log.refetch()} />}>
      <Text variant="caption" muted>
        Every change to bills, payments and who’s on the trip, newest first. Kept by Tripley; nobody can edit it. How people voted isn’t shown.
      </Text>
      <QueryError what="the activity log" query={log} />
      {log.isLoading ? <Loading /> : null}
      {!log.isLoading && !log.error && entries.length === 0 ? (
        <EmptyState icon="history" title="All quiet so far" body="Bills, payments and people joining show up here." />
      ) : null}
      {entries.length > 0 ? (
        <Card testID="activity-log">
          {entries.map((e, i) => {
            const text = describeAudit(e, nameOf, me, base);
            return (
              <View key={e.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow
                  title={text.title}
                  subtitle={
                    <Text variant="caption" muted>
                      {[text.detail, timeAgo(e.at)].filter(Boolean).join('\n')}
                    </Text>
                  }
                />
              </View>
            );
          })}
        </Card>
      ) : null}
      {log.hasNextPage ? (
        <Button title="Show older" kind="secondary" small loading={log.isFetchingNextPage} onPress={() => void log.fetchNextPage()} testID="activity-more" />
      ) : null}
    </Screen>
  );
}
