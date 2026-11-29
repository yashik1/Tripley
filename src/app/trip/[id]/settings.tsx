import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { DateTimeField } from '@/components/DateTimeField';
import { FoundNote, PlaceField } from '@/components/PlaceField';
import { Banner, Button, Card, Field, Loading, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { searchTerm, tripPlacePhoto } from '@/lib/place-photo';
import { deleteTrip, leaveTrip, refreshPlacePhoto, regenerateInviteCode, saveTripAsTemplate, setTripCover, updateMySharing, updateTrip } from '@/lib/api';
import { pickPhoto } from '@/lib/photos';
import { TripCover } from '@/components/Travel';
import { TripThemePicker } from '@/components/TripThemePicker';
import { themeInfo } from '@/lib/trip-themes';
import { confirm } from '@/lib/confirm';
import { errorMessage } from '@/lib/errors';
import { isISODate } from '@/lib/format';
import { keys } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { usePlacePhotoLookup } from '@/lib/place-photo-lookup';
import { deviceTimeZone, timeZoneAt, timeZoneLabel } from '@/lib/timezone';
import { TripCopyCard } from '@/components/TripCopyCard';
import { tripDetails, tripDetailsPatch, type TripDetailsEdits } from '@/lib/trip-details';
import { useTripData } from '@/lib/trip-hooks';
import type { Trip } from '@/lib/types';
import { useSharing } from '@/providers/SharingProvider';
import { space, useTheme } from '@/theme';

export default function TripSettings() {
  const id = useTripId();
  const data = useTripData(id);
  if (!data.trip) return <Loading />;
  return (
    <TripSettingsForm
      key={data.trip.id}
      id={id}
      trip={data.trip}
      isOrganizer={data.isOrganizer}
      isOwner={data.isOwner}
      archived={!!data.myMembership?.archived_at}
      active={data.active}
    />
  );
}

function TripSettingsForm({
  id,
  trip,
  isOrganizer,
  isOwner,
  archived,
  active,
}: {
  id: string;
  trip: Trip;
  isOrganizer: boolean;
  isOwner: boolean;
  archived: boolean;
  active: boolean;
}) {
  const t = useTheme();
  const qc = useQueryClient();
  // "Looking for a photo…" really looks (say, after a save that was offline).
  usePlacePhotoLookup(trip, isOrganizer);
  const sharing = useSharing();
  // Only what this person changed; everything else follows the trip as it is now (see trip-details.ts).
  const [edits, setEdits] = useState<TripDetailsEdits>({});
  const { name, destination, point: destPoint, start, end } = tripDetails(trip, edits);
  const edit = (patch: TripDetailsEdits) => setEdits((e) => ({ ...e, ...patch }));
  const [busy, setBusy] = useState<string | null>(null);
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: keys.trip(id) }),
      qc.invalidateQueries({ queryKey: keys.trips }),
      qc.invalidateQueries({ queryKey: keys.overview }),
      qc.invalidateQueries({ queryKey: keys.sharing }),
    ]);
    await sharing.refresh();
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setSaved(false);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    let done = false;
    await run('save', async () => {
      if (!name.trim()) throw new Error('Give the trip a name.');
      if ((start && !isISODate(start)) || (end && !isISODate(end))) throw new Error('Dates should look like 2026-12-20.');
      if (start && end && end < start) throw new Error('The trip ends before it starts.');
      const patch: Parameters<typeof updateTrip>[1] = tripDetailsPatch(edits);
      const placeChanged = edits.place !== undefined && patch.destination !== (trip.destination ?? null);
      // A destination picked on the map sets the time zone reminders use.
      const pointZone = destPoint && (destPoint.lat !== trip.destination_lat || destPoint.lng !== trip.destination_lng) ? timeZoneAt(destPoint.lat, destPoint.lng) : null;
      if (pointZone && pointZone !== trip.timezone) patch.timezone = pointZone;
      if (Object.keys(patch).length) await updateTrip(id, patch);
      // A new destination gets a new photo (unless the organizer chose the illustration).
      if (placeChanged && !trip.place_photo_off) await refreshPlacePhoto({ ...trip, destination: patch.destination ?? null });
      setSaved(true);
      done = true;
    });
    // Saved (and reloaded, unless that failed): the form shows the trip again, with nothing left over to save twice.
    if (done) setEdits({});
  };

  if (!isOrganizer) {
    return (
      <Screen>
        <ArrivalAlertsCard tripId={id} />
        {themeInfo(trip.theme) ? (
          <Text testID="settings-theme-readonly">
            Trip theme: {themeInfo(trip.theme)?.emoji} {themeInfo(trip.theme)?.label}
          </Text>
        ) : null}
        <Text muted>Only the organizer can change trip details.</Text>
        <TripCopyCard trip={trip} archived={archived} />
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Button
          title="Leave trip"
          kind="danger"
          loading={busy === 'leave'}
          onPress={async () => {
            if (!(await confirm('Leave this trip?', 'You will stop sharing your location and lose access to its bills.', 'Leave', true))) return;
            await run('leave', () => leaveTrip(id));
            router.dismissTo('/');
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {saved ? <Banner tone="success">Saved.</Banner> : null}
      <ArrivalAlertsCard tripId={id} />
      <Card>
        <Text variant="label">Cover photo</Text>
        <TripCover seed={trip.id} path={trip.cover_path} theme={trip.theme} place={tripPlacePhoto(trip)} height={140} />
        <Row>
          <Button
            title={trip.cover_path ? 'Change photo' : 'Add a cover photo'}
            icon="photo"
            kind="secondary"
            small
            style={{ flex: 1 }}
            loading={busy === 'cover'}
            testID="cover-pick"
            onPress={() =>
              run('cover', async () => {
                const uri = await pickPhoto(false);
                if (uri) await setTripCover(id, uri);
              })
            }
          />
          {trip.cover_path ? (
            <Button title="Use the illustration" kind="ghost" small style={{ flex: 1 }} onPress={() => run('cover', () => updateTrip(id, { cover_path: null }))} />
          ) : null}
        </Row>
        <Text variant="caption" faint>Only people on the trip can see it.</Text>
        {trip.destination ? (
          <View style={{ gap: space.xs }} testID="place-photo-settings">
            <Row gap={space.md}>
              <View style={{ flex: 1 }}>
                <Text variant="label">Photo of {searchTerm(trip.destination)}</Text>
                <Text variant="caption" muted testID="place-photo-status">
                  {trip.place_photo_off
                    ? 'Off: the illustration shows instead.'
                    : tripPlacePhoto(trip)
                      ? `A famous photo from Wikipedia${trip.cover_path ? ', behind your own photo' : ''}. 📷 ${trip.place_photo_credit}`
                      : trip.place_photo_for === trip.destination.trim()
                        ? 'No free photo found on Wikipedia, so the illustration shows.'
                        : 'Looking for a photo…'}
                </Text>
              </View>
              <Switch
                value={!trip.place_photo_off}
                disabled={busy === 'place'}
                onValueChange={(on) =>
                  run('place', async () => {
                    await updateTrip(id, { place_photo_off: !on });
                    if (on && trip.place_photo_for !== trip.destination?.trim()) await refreshPlacePhoto(trip);
                  })
                }
                trackColor={{ true: t.primary, false: t.border }}
                thumbColor="#fff"
                accessibilityLabel={`Photo of ${searchTerm(trip.destination)} from Wikipedia`}
                testID="place-photo-switch"
              />
            </Row>
            {!trip.place_photo_off && tripPlacePhoto(trip) ? (
              <Button
                title="Find another photo"
                icon="refresh"
                kind="ghost"
                small
                loading={busy === 'another'}
                testID="place-photo-another"
                onPress={() =>
                  run('another', async () => {
                    const result = await refreshPlacePhoto(trip, { another: true });
                    if (result === 'no-more') throw new Error('No other free photo found; keeping this one.');
                    if (result === 'offline') throw new Error('Wikipedia couldn’t be reached. Try again in a moment.');
                  })
                }
                style={{ alignSelf: 'flex-start' }}
              />
            ) : null}
          </View>
        ) : null}
      </Card>
      <Card testID="settings-theme">
        <Text variant="label">Trip theme</Text>
        <TripThemePicker value={trip.theme ?? null} disabled={busy === 'theme'} onChange={(theme) => run('theme', () => updateTrip(id, { theme }))} />
        <Text variant="caption" faint>Sets the trip’s colours and cover art, and suggests packing, scavenger-hunt and bucket-list ideas. Everyone on the trip sees it.</Text>
      </Card>
      <Card>
        <Field label="Trip name" value={name} onChangeText={(text) => edit({ name: text })} maxLength={80} testID="settings-name" />
        <PlaceField
          label="Destination"
          testID="settings-destination"
          scope="area"
          value={destination}
          onChangeText={(text) => edit({ place: { destination: text, point: null } })}
          onPick={(r) => edit({ place: { destination: r.short.slice(0, 80), point: { lat: r.lat, lng: r.lng, address: r.address } } })}
          found={!!destPoint}
          placeholder="Search a town, region or country"
          maxLength={80}
        />
        <FoundNote found={destPoint} typed={destination} />
        <Row gap={space.md} align="flex-start">
          <DateTimeField mode="date" label="Starts" value={start} onChangeText={(v) => edit({ dates: { start: v, end } })} style={{ flex: 1 }} testID="settings-start" />
          <DateTimeField mode="date" label="Ends" value={end} onChangeText={(v) => edit({ dates: { start, end: v } })} min={start || undefined} style={{ flex: 1 }} testID="settings-end" />
        </Row>
        {isOrganizer && active ? (
          <Button
            title={trip.date_window_start ? 'See which dates work for everyone' : 'Not sure? Ask the group which days work'}
            icon="calendar"
            kind="ghost"
            small
            onPress={() => router.push(`/trip/${id}/dates`)}
            testID="settings-find-dates"
            style={{ alignSelf: 'flex-start' }}
          />
        ) : null}
        <Button
          title="Save as a template"
          icon="copyAll"
          kind="ghost"
          small
          loading={busy === 'template'}
          onPress={async () => {
            setBusy('template');
            setTemplateNote(null);
            try {
              await saveTripAsTemplate(id, trip.name);
              await qc.invalidateQueries({ queryKey: keys.templates });
              setTemplateNote('Saved as a template, just for you: the plan, ideas, group tasks and your packing list. Start a new trip from it any time.');
            } catch (e) {
              setTemplateNote(errorMessage(e));
            } finally {
              setBusy(null);
            }
          }}
          testID="settings-template"
          style={{ alignSelf: 'flex-start' }}
        />
        {templateNote ? <Text variant="caption" muted testID="settings-template-note">{templateNote}</Text> : null}
        {isOrganizer ? (
          <Button title="Trip insights" icon="insights" kind="ghost" small onPress={() => router.push(`/trip/${id}/insights`)} testID="settings-insights" style={{ alignSelf: 'flex-start' }} />
        ) : null}
        <Button title="Activity log" icon="history" kind="ghost" small onPress={() => router.push(`/trip/${id}/activity`)} testID="settings-activity" style={{ alignSelf: 'flex-start' }} />
        <Text variant="caption" faint>Currency: {trip.base_currency} (can&apos;t change once bills are added)</Text>
        <TimeZoneRow trip={trip} canEdit={isOrganizer && active} busy={busy === 'timezone'} onSet={(timezone) => run('timezone', () => updateTrip(id, { timezone }))} />
        <Button title="Save" onPress={save} loading={busy === 'save'} testID="settings-save" />
      </Card>

      <Stack gap={space.sm}>
        <SectionTitle>Invite link</SectionTitle>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '500' }}>Anyone with the link can join</Text>
              <Text variant="caption" muted>Turn off once everyone is in.</Text>
            </View>
            <Switch
              value={trip.invite_enabled}
              onValueChange={(v) => run('link', () => updateTrip(id, { invite_enabled: v }))}
              trackColor={{ true: t.primary }}
            />
          </Row>
          <Button
            title="Make a new link"
            kind="secondary"
            small
            loading={busy === 'regen'}
            onPress={async () => {
              if (!(await confirm('Make a new link?', 'The old link will stop working.', 'New link'))) return;
              run('regen', async () => {
                await regenerateInviteCode(id);
              });
            }}
          />
        </Card>
      </Stack>

      <TripCopyCard trip={trip} archived={archived} />

      <Stack gap={space.sm}>
        <SectionTitle>End of trip</SectionTitle>
        <Card>
          {active ? (
            <>
              <Text muted>Ending the trip stops everyone&apos;s location sharing. Bills and balances stay so people can settle up.</Text>
              <Button
                title="End trip now"
                kind="danger"
                loading={busy === 'end'}
                onPress={async () => {
                  if (!(await confirm('End this trip?', 'Location sharing stops for everyone.', 'End trip', true))) return;
                  run('end', () => updateTrip(id, { ended_at: new Date().toISOString() }));
                }}
              />
            </>
          ) : (
            <>
              <Text muted>This trip has ended.</Text>
              {trip.ended_at ? (
                <Button title="Reopen trip" kind="secondary" loading={busy === 'reopen'} onPress={() => run('reopen', () => updateTrip(id, { ended_at: null }))} />
              ) : null}
            </>
          )}
          {isOwner ? (
            <Button
              title="Delete trip"
              kind="ghost"
              loading={busy === 'delete'}
              onPress={async () => {
                if (!(await confirm('Delete this trip?', 'All bills, balances and payments in it are deleted for everyone. This cannot be undone.', 'Delete', true))) return;
                await run('delete', () => deleteTrip(id));
                router.dismissTo('/');
              }}
              testID="trip-delete"
            />
          ) : (
            // A co-organizer can step away like anyone else; only the organizer deletes the trip.
            <Button
              title="Leave trip"
              kind="ghost"
              loading={busy === 'leave'}
              onPress={async () => {
                if (!(await confirm('Leave this trip?', 'You will stop sharing your location and lose access to its bills.', 'Leave', true))) return;
                await run('leave', () => leaveTrip(id));
                router.dismissTo('/');
              }}
              testID="trip-leave"
            />
          )}
        </Card>
      </Stack>
    </Screen>
  );
}

/** Your own setting: hear when people arrive at the trip's places. */
function ArrivalAlertsCard({ tripId }: { tripId: string }) {
  const qc = useQueryClient();
  const { myMembership } = useTripData(tripId);
  const [error, setError] = useState<string | null>(null);
  const on = myMembership?.arrival_alerts ?? true;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }} gap={space.md}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label">Arrival alerts</Text>
          <Text variant="caption" muted>Get told when someone arrives at a place pinned with alerts, like where you&apos;re staying.</Text>
        </View>
        <Switch
          testID="arrival-alerts-switch"
          value={on}
          onValueChange={async (value) => {
            setError(null);
            try {
              await updateMySharing(tripId, { arrival_alerts: value });
              await qc.invalidateQueries({ queryKey: keys.members(tripId) });
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        />
      </Row>
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}

/** Which local time reminders use, with a way to switch to this device's. */
function TimeZoneRow({ trip, canEdit, busy, onSet }: { trip: Trip; canEdit: boolean; busy: boolean; onSet: (tz: string) => void }) {
  const here = deviceTimeZone();
  const there = timeZoneAt(trip.destination_lat, trip.destination_lng);
  const tz = trip.timezone;
  const other = [there, here].find((z) => z && z !== tz) ?? null;
  return (
    <Stack gap={space.xs}>
      <Text variant="caption" faint testID="settings-timezone">
        {tz ? `Reminders use ${timeZoneLabel(tz)}.` : 'No time zone yet, so no reminders at set times.'}
      </Text>
      {canEdit && other ? (
        <Button
          title={`Use ${other.replace(/_/g, ' ')}${other === there ? ' (the destination)' : ' (this device)'}`}
          kind="ghost"
          small
          loading={busy}
          onPress={() => onSet(other)}
          testID="settings-timezone-use"
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Stack>
  );
}
