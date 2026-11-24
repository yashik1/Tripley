import { useQueryClient } from '@tanstack/react-query';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { PlaceField } from '@/components/PlaceField';
import { TripMap } from '@/components/TripMap';
import type { MapPerson, MapPlace, MapTarget } from '@/components/TripMap.types';
import { Avatar, Banner, Button, Chip, IconButton, initials, Row, Text } from '@/components/ui';
import { updateMySharing } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate, isStale, timeAgo, todayISO } from '@/lib/format';
import { describeOffset } from '@/lib/geo';
import { centreOf, pinKindFor, type GeoResult } from '@/lib/geocode';
import { directionsUrl } from '@/lib/map-links';
import { keys, useItinerary, useLocations, usePlaces } from '@/lib/queries';
import { stopsForMap, timeRange } from '@/lib/itinerary';
import { SHARE_CHOICES, shareUntil, sharingUntilLabel, type ShareChoice } from '@/lib/sharing-time';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import type { Member } from '@/lib/types';
import { useSharing } from '@/providers/SharingProvider';
import { colorFor, radius, space, useTheme } from '@/theme';

export default function TripMapScreen() {
  const id = useTripId();
  const t = useTheme();
  const qc = useQueryClient();
  const { me, members, byId, myMembership, active, trip } = useTripData(id);
  const locations = useLocations(id);
  const placesQuery = usePlaces(id);
  const itinerary = useItinerary(id);
  const sharing = useSharing();
  // ?day=2026-12-02: show that day's stops, numbered, with the walk between them (from the plan's route card).
  const { day: routeDay } = useLocalSearchParams<{ day?: string }>();
  const [picking, setPicking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [fitToken, setFitToken] = useState(0);
  const [keepAwake, setKeepAwake] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<GeoResult | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!keepAwake) return;
    activateKeepAwakeAsync('tripley-map').catch(() => undefined);
    return () => {
      deactivateKeepAwake('tripley-map').catch(() => undefined);
    };
  }, [keepAwake]);

  const people: MapPerson[] = useMemo(
    () =>
      (locations.data ?? [])
        .filter((l) => byId.has(l.user_id))
        .map((l) => {
          const m = byId.get(l.user_id)!;
          return {
            id: l.user_id,
            name: m.profile.display_name || 'Friend',
            initials: initials(m.profile.display_name || '?'),
            color: colorFor(l.user_id),
            lat: l.lat,
            lng: l.lng,
            ago: timeAgo(l.updated_at, now),
            stale: isStale(l.updated_at, m.sharing_mode, now),
            isMe: l.user_id === me,
          };
        }),
    [locations.data, byId, me, now],
  );
  const dayStops = useMemo(
    () =>
      routeDay
        ? (itinerary.data ?? []).filter((i) => i.day === routeDay && i.lat != null && i.lng != null).sort((a, b) => a.position - b.position)
        : stopsForMap(itinerary.data ?? [], todayISO()),
    [itinerary.data, routeDay],
  );
  const route = useMemo(() => (routeDay ? dayStops.map((s) => ({ lat: s.lat!, lng: s.lng! })) : null), [routeDay, dayStops]);
  const places: MapPlace[] = useMemo(
    () =>
      (placesQuery.data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        lat: p.lat,
        lng: p.lng,
        radiusM: p.radius_m,
        alerts: p.alerts,
      })).concat(
        // The plan's stops for today (or the next day with stops), or the day whose route is shown.
        dayStops.map((s, k) => ({
          id: `stop:${s.id}`,
          name: [routeDay ? `${k + 1}.` : null, timeRange(s), s.title].filter(Boolean).join(' '),
          kind: 'other' as const,
          emoji: '🗓️',
          lat: s.lat!,
          lng: s.lng!,
          radiusM: 0,
          alerts: false,
        })),
      ),
    [placesQuery.data, dayStops, routeDay],
  );
  const myPos = people.find((p) => p.isMe);
  // Search near the destination, else the pins, else wherever the group is.
  const dLat = trip?.destination_lat ?? null;
  const dLng = trip?.destination_lng ?? null;
  const near = useMemo(
    () => (dLat != null && dLng != null ? { lat: dLat, lng: dLng } : centreOf(places) ?? centreOf(people)),
    [dLat, dLng, places, people],
  );
  const target: MapTarget | null = result ? { key: result.id, lat: result.lat, lng: result.lng, label: result.name } : null;
  const clearSearch = () => {
    setResult(null);
    setSearch('');
  };
  const pinAt = (lat: number, lng: number) => {
    setPicking(false);
    router.push({ pathname: '/trip/[id]/place/new', params: { id, lat: lat.toFixed(6), lng: lng.toFixed(6) } });
  };
  const focused = people.find((p) => p.id === focusId);
  const sharingOn = myMembership?.location_sharing ?? false;

  const setMySharing = async (patch: { location_sharing?: boolean; sharing_mode?: 'live' | 'saver'; sharing_until?: string | null }) => {
    setBusy(true);
    setError(null);
    try {
      await updateMySharing(id, patch);
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.members(id) }),
        qc.invalidateQueries({ queryKey: keys.locations(id) }),
        qc.invalidateQueries({ queryKey: keys.sharing }),
      ]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TripMap
        people={people}
        places={places}
        focusId={focusId}
        onSelect={setFocusId}
        onPlacePress={(placeId) =>
          placeId.startsWith('stop:')
            ? router.push({ pathname: '/trip/[id]/plan/[itemId]', params: { id, itemId: placeId.slice(5) } })
            : router.push({ pathname: '/trip/[id]/place/[placeId]', params: { id, placeId } })
        }
        picking={picking}
        onPick={pinAt}
        fitToken={fitToken}
        target={target}
        route={route}
      />

      <View style={styles.topOverlay} pointerEvents="box-none">
        {!picking ? (
          <PlaceField
            value={search}
            onChangeText={(text) => {
              setSearch(text);
              if (!text.trim()) setResult(null);
            }}
            onPick={(r) => {
              setSearch(r.name);
              setResult(r);
              setFocusId(null);
            }}
            near={near}
            placeholder="Search the map: a place or an address"
            testID="map-search"
          />
        ) : null}
        {picking ? (
          <Banner
            tone="info"
            icon="pin"
            title="Tap the map where the place is"
            action={
              <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                {myPos ? <Button title="Use where I am" small onPress={() => pinAt(myPos.lat, myPos.lng)} testID="pin-here" /> : null}
                <Button title="Cancel" small kind="secondary" onPress={() => setPicking(false)} />
              </Row>
            }>
            A stay, the airport, a meeting point, a great find or a memory.
          </Banner>
        ) : (
          <StatusBanner
            active={active}
            sharingOn={sharingOn}
            busy={busy}
            onShare={(choice) => setMySharing({ location_sharing: true, sharing_until: shareUntil(choice) })}
          />
        )}
        {error ? <Banner tone="danger">{error}</Banner> : null}
      </View>

      <View style={[styles.sheet, { backgroundColor: t.surface, borderColor: t.border }]}>
        {result ? (
          <View style={{ gap: space.sm, paddingBottom: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }} testID="map-search-card">
            <Row gap={space.sm} style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="heading" numberOfLines={1}>{result.name}</Text>
                <Text variant="caption" muted numberOfLines={2}>{result.address}</Text>
              </View>
              <IconButton icon="close" label="Clear search" onPress={clearSearch} size={18} />
            </Row>
            <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
              <Button
                title="Pin it"
                icon="pin"
                small
                testID="map-search-pin"
                onPress={() =>
                  router.push({
                    pathname: '/trip/[id]/place/new',
                    params: { id, lat: result.lat.toFixed(6), lng: result.lng.toFixed(6), name: result.name, kind: pinKindFor(result.category), note: result.address },
                  })
                }
              />
              <Button
                title="Add to bucket list"
                icon="idea"
                small
                kind="secondary"
                testID="map-search-idea"
                onPress={() =>
                  router.push({
                    pathname: '/trip/[id]/idea/new',
                    params: { id, name: result.name, address: result.address, lat: String(result.lat), lng: String(result.lng) },
                  })
                }
              />
              <Button title="Directions" icon="directions" small kind="ghost" onPress={() => Linking.openURL(directionsUrl(result.lat, result.lng))} />
            </Row>
          </View>
        ) : null}
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="heading">Who&apos;s where</Text>
          <Chip label="Fit all" onPress={() => { setFocusId(null); setFitToken((n) => n + 1); }} />
        </Row>
        <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
          <Chip label="📍 Pin a place" selected={picking} onPress={() => setPicking((v) => !v)} testID="pin-place" />
          {routeDay ? (
            <Chip label={`🧭 Walk for ${formatDate(routeDay)} ✕`} selected onPress={() => router.setParams({ day: undefined })} testID="map-route-chip" />
          ) : null}
          <Chip label={keepAwake ? 'Screen on' : 'Keep screen on'} selected={keepAwake} onPress={() => setKeepAwake((v) => !v)} />
        </Row>

        <ScrollView style={{ maxHeight: 200 }} contentContainerStyle={{ gap: 2 }}>
          {members.map((m) => (
            <MemberRow
              key={m.user_id}
              m={m}
              me={me}
              location={people.find((p) => p.id === m.user_id)}
              myPos={myPos}
              focused={focusId === m.user_id}
              onPress={() => setFocusId(m.user_id)}
              onFind={() => router.push({ pathname: '/trip/[id]/find/[userId]', params: { id, userId: m.user_id } })}
            />
          ))}
        </ScrollView>

        {focused && !focused.isMe ? (
          <Button
            title={`Directions to ${focused.name.split(' ')[0]}`}
            icon="directions"
            kind="secondary"
            small
            onPress={() => Linking.openURL(directionsUrl(focused.lat, focused.lng))}
          />
        ) : null}

        {active && sharingOn ? (
          <Text variant="caption" muted testID="sharing-until">
            {`You're sharing your location ${sharingUntilLabel(myMembership?.sharing_until)}.`}
          </Text>
        ) : null}
        {active && sharingOn ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={space.xs}>
              <Chip
                label="Live"
                selected={myMembership?.sharing_mode === 'live'}
                onPress={() => setMySharing({ sharing_mode: 'live' })}
              />
              <Chip
                label="Battery saver"
                selected={myMembership?.sharing_mode === 'saver'}
                onPress={() => setMySharing({ sharing_mode: 'saver' })}
              />
            </Row>
            <Button title="Stop sharing" icon="pause" kind="secondary" small loading={busy} onPress={() => setMySharing({ location_sharing: false })} testID="sharing-stop" />
          </Row>
        ) : null}
        {!sharing.supportsBackground ? null : sharing.status === 'background' && sharingOn ? (
          <Text variant="caption" faint>Sharing even when Tripley is closed, {sharingUntilLabel(myMembership?.sharing_until)}.</Text>
        ) : null}
        {sharing.supportsBackground && sharingOn ? (
          <Text variant="caption" color={t.primary} onPress={() => router.push('/battery-help')} testID="battery-help-link">
            Location stops when Tripley is closed? Here’s how to keep it on.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function StatusBanner({
  active,
  sharingOn,
  busy,
  onShare,
}: {
  active: boolean;
  sharingOn: boolean;
  busy: boolean;
  onShare: (choice: ShareChoice) => void;
}) {
  const sharing = useSharing();
  if (!active) {
    return <Banner tone="info" icon="location" title="This trip has ended">Location sharing is off for this trip.</Banner>;
  }
  if (!sharingOn) {
    return (
      <Banner
        tone="info"
        icon="location"
        title="Your location is off"
        action={
          <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
            {SHARE_CHOICES.map((c) => (
              <Button key={c.value} title={c.label} small kind={c.value === 'trip' ? 'primary' : 'secondary'} disabled={busy} onPress={() => onShare(c.value)} testID={`share-${c.value}`} />
            ))}
          </Row>
        }>
        Share where you are with the people on this trip, for as long as you choose. Only they see it, and you can stop at any time.
      </Banner>
    );
  }
  switch (sharing.status) {
    case 'needs-permission':
      return (
        <Banner
          tone="info"
          icon="location"
          title="Share your location with the group"
          action={<Button title="Turn on location" small onPress={sharing.enable} testID="enable-location" />}>
          {sharing.supportsBackground
            ? 'Choose "Allow While Using", then "Change to Always Allow" so friends can still see you when the app is closed.'
            : 'Your browser will ask for permission.'}
        </Banner>
      );
    case 'denied':
      return (
        <Banner
          tone="danger"
          icon="location"
          title="Location is off for Tripley"
          action={sharing.supportsBackground ? <Button title="Open settings" small kind="secondary" onPress={sharing.openSettings} /> : undefined}>
          {sharing.supportsBackground
            ? 'Turn on location for Tripley in Settings (choose "Always").'
            : 'Allow location for this site in your browser settings, then reload.'}
        </Banner>
      );
    case 'foreground':
      return sharing.supportsBackground ? (
        <Banner
          tone="warning"
          icon="location"
          title="Only sharing while Tripley is open"
          action={<Button title="Allow always" small kind="secondary" onPress={sharing.enable} />}>
          Allow location &quot;Always&quot; so friends can see you when the app is closed.
        </Banner>
      ) : (
        <Banner tone="info" icon="location" title="Sharing while this page is open">
          Install the Tripley app to keep sharing when it&apos;s closed.
        </Banner>
      );
    case 'unavailable':
      return <Banner tone="warning" icon="location" title="Location services are off">Turn on location services on this device.</Banner>;
    default:
      return null;
  }
}

function MemberRow({
  m,
  me,
  location,
  myPos,
  focused,
  onPress,
  onFind,
}: {
  m: Member;
  me: string;
  location?: MapPerson;
  myPos?: MapPerson;
  focused: boolean;
  onPress: () => void;
  onFind: () => void;
}) {
  const t = useTheme();
  const name = m.user_id === me ? 'You' : m.profile.display_name || 'Friend';
  let status: string;
  if (!m.location_sharing) status = 'Not sharing';
  else if (!location) status = 'No location yet';
  else {
    const dist = myPos && !location.isMe ? ` · ${describeOffset(myPos, location)}` : '';
    status = `${location.stale ? 'Last seen' : 'Updated'} ${location.ago}${dist}`;
  }
  return (
    <Pressable
      onPress={location ? onPress : undefined}
      style={({ pressed }) => [
        { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.md },
        focused && { backgroundColor: t.surfaceAlt },
        pressed && { opacity: 0.7 },
      ]}>
      <Avatar id={m.user_id} name={m.profile.display_name || '?'} url={m.profile.avatar_url} size={34} dimmed={!location || location.stale} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '500' }} numberOfLines={1}>{name}</Text>
        <Text variant="caption" muted numberOfLines={1}>{status}</Text>
      </View>
      {location && myPos && !location.isMe ? (
        <IconButton icon="navigate" label={`Find ${name}`} color={t.primary} size={20} onPress={onFind} />
      ) : location ? (
        <Icon name="myLocation" size={18} color={t.textFaint} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topOverlay: { position: 'absolute', top: space.md, left: space.md, right: space.md, gap: space.sm },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg,
    gap: space.md,
  },
});
