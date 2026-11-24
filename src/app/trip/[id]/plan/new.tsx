/**
 * Add a stop to the plan, or edit one (?itemId=…). A stop can take its map
 * point from a pinned place or from where you are now, so it shows on the map
 * and gets directions.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack as RouterStack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { CurrencyPicker } from '@/components/CurrencyPicker';
import { DateTimeField } from '@/components/DateTimeField';
import { FoundNote, PlaceField } from '@/components/PlaceField';
import { placeEmoji } from '@/components/TripMap.types';
import { Banner, Button, Card, Chip, Field, LoadError, Loading, Row, Screen, Stack, Text } from '@/components/ui';
import { addItineraryItemOnce, updateItineraryItem, type ItineraryInput } from '@/lib/api';
import { minorToInput, parseAmount } from '@/lib/currency';
import { newClientId } from '@/lib/ids';
import { queueStop } from '@/lib/plan-outbox';
import { errorMessage, isNetworkError } from '@/lib/errors';
import { formatDate, todayISO } from '@/lib/format';
import { normalizeStopUrl, parseTime, planDays, shortTime, STOP_KINDS } from '@/lib/itinerary';
import { keys, useItinerary, usePlaces } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import type { GeoResult } from '@/lib/geocode';
import type { ItineraryItem, StopKind } from '@/lib/types';
import { useSearchNear } from '@/lib/use-search-near';
import { useMyFix } from '@/location/compass';
import { space } from '@/theme';

type Point = { lat: number; lng: number; label: string } | null;

export default function PlanItemForm() {
  const id = useTripId();
  const { itemId, day: dayParam } = useLocalSearchParams<{ itemId?: string; day?: string }>();
  const { trip, loading } = useTripData(id);
  const itinerary = useItinerary(id);
  const existing = itemId ? itinerary.data?.find((i) => i.id === itemId) : undefined;
  if (itinerary.error && !itinerary.data) return <LoadError what="the plan" error={itinerary.error} onRetry={() => void itinerary.refetch()} />;
  if (itemId && !existing) return itinerary.isLoading || loading ? <Loading /> : <Missing />;
  // Wait for the trip so the day choices (and the default day) come from its dates.
  if (loading || !trip) return <Loading />;
  return <Form key={existing?.id ?? 'new'} tripId={id} existing={existing} initialDay={dayParam} trip={trip} items={itinerary.data ?? []} />;
}

function Missing() {
  return (
    <Screen>
      <Banner tone="info" title="This stop isn’t in the plan any more">Someone may have removed it.</Banner>
      <Button title="Back to the plan" kind="secondary" onPress={() => router.back()} />
    </Screen>
  );
}

function Form({
  tripId,
  existing,
  initialDay,
  trip,
  items,
}: {
  tripId: string;
  existing?: ItineraryItem;
  initialDay?: string;
  trip: { starts_on: string | null; ends_on: string | null; base_currency: string } | null;
  items: ItineraryItem[];
}) {
  const qc = useQueryClient();
  const places = usePlaces(tripId);
  const fix = useMyFix();
  const near = useSearchNear(tripId);
  const today = todayISO();
  const days = useMemo(() => planDays(trip ?? { starts_on: null, ends_on: null }, items, today), [trip, items, today]);
  const [chosenDay, setDay] = useState(existing?.day ?? initialDay ?? days[0]?.day ?? today);
  // Only days the trip allows can be picked (the server checks this too).
  const day = days.some((d) => d.day === chosenDay) ? chosenDay : days[0]?.day ?? today;
  const [title, setTitle] = useState(existing?.title ?? '');
  const [start, setStart] = useState(shortTime(existing?.starts_at ?? null) ?? '');
  const [end, setEnd] = useState(shortTime(existing?.ends_at ?? null) ?? '');
  const [placeName, setPlaceName] = useState(existing?.place_name ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [kind, setKind] = useState<StopKind | null>(existing?.kind ?? null);
  const [costCurrency, setCostCurrency] = useState(existing?.cost_currency ?? trip?.base_currency ?? 'USD');
  const [cost, setCost] = useState(existing?.cost_minor != null && existing.cost_currency ? minorToInput(existing.cost_minor, existing.cost_currency) : '');
  const [link, setLink] = useState(existing?.url ?? '');
  const [point, setPoint] = useState<Point>(
    existing?.lat != null && existing.lng != null ? { lat: existing.lat, lng: existing.lng, label: existing.place_name ?? 'Saved spot' } : null,
  );
  // Set when the place came from search, so editing the text afterwards un-checks it.
  const [found, setFound] = useState<Pick<GeoResult, 'address'> | null>(
    existing?.lat != null && existing.address ? { address: existing.address } : null,
  );
  const pick = (r: GeoResult, fillName: boolean) => {
    if (fillName || !placeName.trim()) setPlaceName(r.name.slice(0, 120));
    setAddress(r.address.slice(0, 300));
    setPoint({ lat: r.lat, lng: r.lng, label: r.name });
    setFound(r);
  };
  const typed = (set: (v: string) => void) => (text: string) => {
    set(text);
    if (found) {
      setFound(null);
      setPoint(null);
    }
  };
  const [busy, setBusy] = useState(false);
  // One id per new stop, so sending it again after being offline can't add it twice.
  const [clientId] = useState(() => newClientId());
  const userId = useTripData(tripId).me;
  const [error, setError] = useState<string | null>(null);

  const startTime = parseTime(start);
  const endTime = parseTime(end);
  const timeError =
    startTime === undefined || endTime === undefined
      ? 'Use a time like 9:30 or 21:00.'
      : endTime && !startTime
        ? 'Add a start time too.'
        : startTime && endTime && endTime <= startTime
          ? 'The end time should be after the start.'
          : null;

  const costMinor = cost.trim() ? parseAmount(cost, costCurrency) : null;
  const costError = cost.trim() && (costMinor === null || costMinor < 0) ? 'Enter the cost as a number, like 25 or 12.50.' : null;
  const url = normalizeStopUrl(link);
  const linkError = url === undefined ? 'Enter a web address, like example.com/tickets (https only).' : null;

  const leave = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/trip/[id]/plan', params: { id: tripId } }));

  const save = async () => {
    if (!title.trim()) return setError('What’s the plan? Give it a name.');
    if (timeError) return setError(timeError);
    if (costError) return setError(costError);
    if (linkError) return setError(linkError);
    setBusy(true);
    setError(null);
    const input: ItineraryInput = {
      day,
      title: title.trim(),
      starts_at: startTime ?? null,
      ends_at: endTime ?? null,
      place_name: placeName.trim() || null,
      address: address.trim() || null,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
      notes: notes.trim() || null,
      kind,
      cost_minor: costMinor ?? null,
      cost_currency: costMinor != null ? costCurrency : null,
      url: url ?? null,
    };
    try {
      if (existing) await updateItineraryItem(existing.id, input);
      else await addItineraryItemOnce(tripId, input, clientId);
      await qc.invalidateQueries({ queryKey: keys.itinerary(tripId) });
      leave();
    } catch (e) {
      if (!existing && userId && isNetworkError(e)) {
        // Offline: keep it on this device and add it when the connection is back.
        await queueStop({ clientId, userId, tripId, input });
        leave();
        return;
      }
      setError(isNetworkError(e) ? 'You’re offline. Changes to a saved stop need a connection.' : errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={existing ? 'Save changes' : 'Add to the plan'} icon="check" onPress={save} loading={busy} testID="save-stop" />}>
      <RouterStack.Screen options={{ title: existing ? 'Edit stop' : 'Add to the plan' }} />
      <Field label="What’s the plan?" testID="stop-title" value={title} onChangeText={setTitle} placeholder="Tile museum, dinner at Taberna…" maxLength={120} />

      <Stack gap={space.sm}>
        <Text variant="label" muted>What is it? (optional)</Text>
        <Row style={{ flexWrap: 'wrap' }} gap={space.xs}>
          {STOP_KINDS.map((k) => (
            <Chip
              key={k.value}
              label={`${k.emoji} ${k.label}`}
              selected={kind === k.value}
              onPress={() => setKind(kind === k.value ? null : k.value)}
              testID={`stop-kind-${k.value}`}
            />
          ))}
        </Row>
      </Stack>

      <Stack gap={space.sm}>
        <Text variant="label" muted>Day</Text>
        <Row style={{ flexWrap: 'wrap' }} gap={space.xs}>
          {days.map((d) => (
            <Chip key={d.day} label={`${d.label} · ${formatDate(d.day)}`} selected={day === d.day} onPress={() => setDay(d.day)} testID={`stop-day-${d.day}`} />
          ))}
        </Row>
      </Stack>

      <Row gap={space.md} align="flex-start">
        <DateTimeField mode="time" label="Starts" testID="stop-start" value={start} onChangeText={setStart} placeholder="10:00" style={{ flex: 1 }} />
        <DateTimeField mode="time" label="Ends (optional)" testID="stop-end" value={end} onChangeText={setEnd} placeholder="11:30" style={{ flex: 1 }} />
      </Row>
      {timeError && (start || end) ? <Text variant="caption" muted>{timeError}</Text> : null}

      <Card>
        <Text variant="label">Where</Text>
        <PlaceField
          label="Place"
          testID="stop-place"
          value={placeName}
          near={near}
          onChangeText={typed(setPlaceName)}
          onPick={(r) => pick(r, true)}
          found={!!found}
          placeholder="Search a place: Museu Nacional do Azulejo"
          maxLength={120}
        />
        <PlaceField
          label="Address (optional)"
          testID="stop-address"
          value={address}
          near={near}
          onChangeText={typed(setAddress)}
          onPick={(r) => pick(r, false)}
          found={!!found}
          placeholder="Or search the address"
        />
        <FoundNote found={found} typed={address || placeName} testID="stop-found" />
        <Text variant="caption" muted>
          {point ? `On the map: ${point.label}` : 'Add a map point so it shows on the map with directions.'}
        </Text>
        <Row style={{ flexWrap: 'wrap' }} gap={space.xs}>
          {(places.data ?? []).slice(0, 8).map((p) => (
            <Chip
              key={p.id}
              label={`${placeEmoji(p.kind)} ${p.name}`}
              selected={point?.lat === p.lat && point?.lng === p.lng}
              onPress={() => {
                setFound(null);
                setPoint({ lat: p.lat, lng: p.lng, label: p.name });
                if (!placeName.trim()) setPlaceName(p.name);
              }}
            />
          ))}
          {fix ? (
            <Chip
              label="📍 Where I am now"
              selected={point?.label === 'Where I was'}
              onPress={() => {
                setFound(null);
                setPoint({ lat: fix.lat, lng: fix.lng, label: 'Where I was' });
              }}
              testID="stop-here"
            />
          ) : null}
          {point ? (
            <Chip
              label="No map point"
              onPress={() => {
                setFound(null);
                setPoint(null);
              }}
            />
          ) : null}
        </Row>
      </Card>

      <Row gap={space.md} align="flex-start">
        <Field
          label="Cost per person (optional)"
          testID="stop-cost"
          value={cost}
          onChangeText={setCost}
          placeholder="25"
          keyboardType="decimal-pad"
          style={{ flex: 1 }}
        />
        <View style={{ width: 130 }}>
          <CurrencyPicker label="Currency" value={costCurrency} onChange={setCostCurrency} />
        </View>
      </Row>
      {costError ? <Text variant="caption" muted>{costError}</Text> : <Text variant="caption" faint>Just so everyone knows; it isn’t a bill and doesn’t change balances.</Text>}
      <Field
        label="Link (optional)"
        testID="stop-url"
        value={link}
        onChangeText={setLink}
        placeholder="Tickets, menu or booking page"
        autoCapitalize="none"
        keyboardType="url"
        maxLength={500}
      />
      {linkError && link.trim() ? <Text variant="caption" muted>{linkError}</Text> : null}

      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Booking ref, what to bring, who has the tickets…" maxLength={1000} multiline />
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Screen>
  );
}
