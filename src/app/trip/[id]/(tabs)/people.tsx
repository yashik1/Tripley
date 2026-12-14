import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl } from 'react-native';

import { GroupPrefsCard } from '@/components/GroupPrefsCard';
import { Avatar, Banner, Button, Card, IconButton, ListRow, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { cancelInvitation, removeMember, setMemberRole, transferTrip } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { errorMessage } from '@/lib/errors';
import { timeAgo } from '@/lib/format';
import { keys, useSentInvitations } from '@/lib/queries';
import { sharingUntilLabel } from '@/lib/sharing-time';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { space, useTheme } from '@/theme';

export default function PeopleTab() {
  const id = useTripId();
  const t = useTheme();
  const qc = useQueryClient();
  const { members, me, isOrganizer, isOwner, refetch, loading, trip, nameOf } = useTripData(id);
  const invites = useSentInvitations(id);
  const [error, setError] = useState<string | null>(null);

  const remove = async (userId: string, name: string) => {
    if (!(await confirm(`Remove ${name}?`, 'They will lose access to this trip. Their bills stay in the history.', 'Remove', true))) return;
    try {
      await removeMember(id, userId);
      await qc.invalidateQueries({ queryKey: keys.members(id) });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // The organizer's own choices for someone: co-organizer or not, or hand the trip over.
  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
      await Promise.all([qc.invalidateQueries({ queryKey: keys.members(id) }), qc.invalidateQueries({ queryKey: keys.trip(id) }), qc.invalidateQueries({ queryKey: keys.trips })]);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const handOver = async (userId: string, name: string) => {
    if (!(await confirm(`Hand the trip to ${name}?`, `${name} becomes the organizer: they can delete the trip and choose co-organizers. You stay on as a co-organizer.`, 'Hand over', true))) return;
    await act(() => transferTrip(id, userId));
  };

  const cancel = async (invitationId: string) => {
    try {
      await cancelInvitation(invitationId);
      await qc.invalidateQueries({ queryKey: keys.sentInvites(id) });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => { refetch(); invites.refetch(); }} />}
      footer={<Button title="Invite friends" icon="personAdd" onPress={() => router.push(`/trip/${id}/invite`)} />}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Stack gap={space.sm}>
        <SectionTitle>{loading ? 'People' : `${members.length} ${members.length === 1 ? 'person' : 'people'}`}</SectionTitle>
        <Card>
          {members.map((m) => {
            const name = m.profile.display_name || 'Friend';
            return (
              <ListRow
                key={m.user_id}
                left={<Avatar id={m.user_id} name={name} url={m.profile.avatar_url} size={40} />}
                title={m.user_id === me ? `${name} (you)` : name}
                subtitle={[
                  m.role === 'organizer' ? 'Organizer' : m.role === 'co_organizer' ? 'Co-organizer' : null,
                  m.location_sharing ? `Sharing location ${sharingUntilLabel(m.sharing_until)}${m.sharing_mode === 'saver' ? ' · battery saver' : ''}` : 'Not sharing location',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                right={
                  m.user_id !== me && m.role !== 'organizer' && (isOwner || (isOrganizer && m.role === 'member')) ? (
                    <IconButton icon="close" label={`Remove ${name}`} color={t.textFaint} onPress={() => remove(m.user_id, name)} />
                  ) : null
                }
              />
            );
          })}
        </Card>
        {isOwner && members.some((m) => m.user_id !== me) ? (
          <Card testID="organizer-roles">
            <Text variant="label">Who helps organize</Text>
            <Text variant="caption" muted>Co-organizers can edit the trip, its dates and plan, tidy anyone’s posts and remove members. Only you can delete the trip or hand it over.</Text>
            {members
              .filter((m) => m.user_id !== me)
              .map((m) => {
                const name = m.profile.display_name || 'Friend';
                return (
                  <Row key={m.user_id} gap={space.xs} style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <Text style={{ flex: 1, minWidth: 120 }}>{name}</Text>
                    <Button
                      title={m.role === 'co_organizer' ? 'Make member' : 'Make co-organizer'}
                      kind="secondary"
                      small
                      onPress={() => act(() => setMemberRole(id, m.user_id, m.role === 'co_organizer' ? 'member' : 'co_organizer'))}
                      testID={`role-${name}`}
                    />
                    <Button title="Hand over" kind="ghost" small onPress={() => handOver(m.user_id, name)} testID={`handover-${name}`} />
                  </Row>
                );
              })}
          </Card>
        ) : null}
      </Stack>

      {trip ? <GroupPrefsCard tripId={id} currency={trip.base_currency} nameOf={nameOf} /> : null}

      {(invites.data ?? []).length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Invited, not in yet</SectionTitle>
          <Card>
            {invites.data!.map((inv) => (
              <ListRow
                key={inv.id}
                title={inv.invitee?.display_name || 'Invited friend'}
                subtitle={`Waiting · sent ${timeAgo(inv.created_at)}`}
                right={<Button title="Cancel" kind="ghost" small onPress={() => cancel(inv.id)} />}
              />
            ))}
          </Card>
        </Stack>
      ) : null}
      <Text variant="caption" faint>
        Everyone on the trip can see each other&apos;s location while sharing is on, and all the bills.
      </Text>
    </Screen>
  );
}
