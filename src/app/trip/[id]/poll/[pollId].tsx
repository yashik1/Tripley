/** One poll (opened from a notification or a list); a "Where to?" poll also compares its places. */
import { router, useLocalSearchParams } from 'expo-router';

import { DestinationCompare } from '@/components/DestinationCompare';
import { PollCard } from '@/components/GroupDecisions';
import { Banner, Button, LoadError, Loading, Screen } from '@/components/ui';
import { usePolls } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';

export default function PollPage() {
  const id = useTripId();
  const { pollId } = useLocalSearchParams<{ pollId: string }>();
  const { me, nameOf, isOrganizer, active, trip, members } = useTripData(id);
  const polls = usePolls(id);
  const poll = polls.data?.find((p) => p.id === pollId);
  if (polls.error && !polls.data) return <LoadError what="this poll" error={polls.error} onRetry={() => void polls.refetch()} />;
  if (polls.isLoading) return <Loading />;
  return (
    <Screen>
      {poll ? (
        <>
          <PollCard poll={poll} me={me} nameOf={nameOf} canModerate={isOrganizer} active={active} compareLink={false} />
          {poll.kind === 'destination' && trip ? (
            <DestinationCompare poll={poll} trip={trip} me={me} members={members.length} nameOf={nameOf} isOrganizer={isOrganizer} active={active} />
          ) : null}
        </>
      ) : (
        <Banner tone="info" title="This poll isn’t here any more">It may have been removed.</Banner>
      )}
      <Button title="All polls" kind="secondary" onPress={() => router.replace(`/trip/${id}/polls`)} />
    </Screen>
  );
}
