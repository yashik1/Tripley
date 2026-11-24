/**
 * Your own choices for a trip: start a new trip from it (the plan moved to
 * new dates, ideas and tasks), and hide it from your list.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { DateTimeField } from '@/components/DateTimeField';
import { Banner, Button, Card, Field, Row, Text } from '@/components/ui';
import { duplicateTrip, setTripArchived } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isISODate, todayISO } from '@/lib/format';
import { keys } from '@/lib/queries';
import type { Trip } from '@/lib/types';
import { space } from '@/theme';

const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function TripCopyCard({ trip, archived }: { trip: Trip; archived: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(`Copy of ${trip.name}`.slice(0, 80));
  const [start, setStart] = useState(inDays(30));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const duplicate = async () => {
    if (!isISODate(start) || start < todayISO()) return setError('Pick a start day from today on.');
    setBusy('copy');
    setError(null);
    try {
      const id = await duplicateTrip(trip.id, start, name.trim() || null);
      await Promise.all([qc.invalidateQueries({ queryKey: keys.trips }), qc.invalidateQueries({ queryKey: keys.overview })]);
      router.replace({ pathname: '/trip/[id]/overview', params: { id } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  const toggleArchive = async () => {
    setBusy('archive');
    setError(null);
    try {
      await setTripArchived(trip.id, !archived);
      await Promise.all([qc.invalidateQueries({ queryKey: keys.members(trip.id) }), qc.invalidateQueries({ queryKey: keys.trips })]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card testID="trip-copy">
      <Text variant="label">Your copy and your list</Text>
      {open ? (
        <>
          <Text variant="caption" muted>
            A new trip of your own with this one’s plan (moved to the new dates), ideas, group tasks and your packing list. People, bills, bookings and photos stay here.
          </Text>
          <Field label="Name" value={name} onChangeText={setName} maxLength={80} testID="copy-name" />
          <DateTimeField mode="date" label="Starts on" value={start} onChangeText={setStart} min={todayISO()} testID="copy-start" />
          <Row gap={space.sm}>
            <Button title="Make the copy" icon="copy" small loading={busy === 'copy'} onPress={duplicate} testID="copy-save" style={{ flex: 1 }} />
            <Button title="Cancel" kind="ghost" small onPress={() => setOpen(false)} />
          </Row>
        </>
      ) : (
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          <Button title="Duplicate trip" icon="copy" kind="secondary" small onPress={() => setOpen(true)} testID="trip-duplicate" />
          <Button
            title={archived ? 'Show in my trips' : 'Archive for me'}
            kind="ghost"
            small
            loading={busy === 'archive'}
            onPress={toggleArchive}
            testID="trip-archive"
          />
        </Row>
      )}
      {archived && !open ? <Text variant="caption" faint>Archived: it’s under “Archived” in your trips. Nobody else is affected.</Text> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}
