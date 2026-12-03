/**
 * "Compare places" under a "Where to?" poll (src/lib/destination-compare.ts):
 * where the group stands and how the winner is worked out, then each place
 * side by side with the group's estimates (per person, for the trip's
 * length), how that fits the budget, who estimated what, and a link to its
 * Wikivoyage guide. Everyone can add or change their own estimates; the
 * organizer can make a place the trip's destination.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { refreshPlacePhoto, setDestinationEstimate, updateTrip } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { formatMoney, minorToInput, parseAmount } from '@/lib/currency';
import { compareDestinations, type ComparedPlace, type DestinationComparison, type DestinationEstimate } from '@/lib/destination-compare';
import { errorMessage } from '@/lib/errors';
import { firstName, formatDate } from '@/lib/format';
import { keys, useDestinationEstimates } from '@/lib/queries';
import { timeZoneAt } from '@/lib/timezone';
import type { Poll, Trip } from '@/lib/types';
import { radius, space, useTheme } from '@/theme';
import { Banner, Button, Card, Field, Row, Stack, Text } from './ui';

const PART_LABEL = { travel: 'getting there', night: 'a night', day: 'a day' } as const;

export function DestinationCompare({
  poll,
  trip,
  me,
  members,
  nameOf,
  isOrganizer,
  active,
}: {
  poll: Poll;
  trip: Trip;
  me: string;
  members: number;
  nameOf: (id: string) => string;
  isOrganizer: boolean;
  active: boolean;
}) {
  const estimates = useDestinationEstimates(trip.id);
  const x = compareDestinations({ poll, estimates: estimates.data ?? [], trip, members, me, nameOf: (id) => (id === me ? 'You' : firstName(nameOf(id))) });
  const sorted = [...x.places].sort((a, b) => b.points - a.points);
  return (
    <Card testID="destination-compare">
      <Text variant="heading">Compare places</Text>
      <Summary x={x} />
      {estimates.error && !estimates.data ? (
        <Banner tone="warning" action={<Button title="Try again" small kind="secondary" onPress={() => void estimates.refetch()} />}>Couldn’t load the estimates.</Banner>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {sorted.map((p) => (
          <Place
            key={p.id}
            place={p}
            x={x}
            trip={trip}
            mine={(estimates.data ?? []).find((e) => e.option_id === p.id && e.user_id === me) ?? null}
            canEstimate={active}
            canChoose={isOrganizer && active}
          />
        ))}
      </View>
    </Card>
  );
}

function Summary({ x }: { x: DestinationComparison }) {
  return (
    <Stack gap={space.xs}>
      <Text variant="label" testID="compare-headline">{x.headline}</Text>
      <Text variant="caption" muted testID="compare-voted">
        {`${x.voted} of ${x.voted + x.waiting} voted`}
        {x.consensus === 'leaning' ? ' · not everyone has the leader near the top' : ''}
      </Text>
      <Text variant="caption" muted testID="compare-rule">{`How it’s decided: ${x.rule}`}</Text>
      <Text variant="caption" muted testID="compare-length">
        {`Estimates are what people on the trip think, not prices. Totals are per person for ${x.days} days and ${x.nights} ${x.nights === 1 ? 'night' : 'nights'}`}
        {x.lengthAssumed ? ' (a guess until the trip has dates or a length).' : '.'}
      </Text>
    </Stack>
  );
}

function Place({ place: p, x, trip, mine, canEstimate, canChoose }: { place: ComparedPlace; x: DestinationComparison; trip: Trip; mine: DestinationEstimate | null; canEstimate: boolean; canChoose: boolean }) {
  const t = useTheme();
  const qc = useQueryClient();
  const base = trip.base_currency;
  const money = (m: number) => formatMoney(m, base);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = (trip.destination ?? '').trim().toLowerCase() === p.label.trim().toLowerCase();

  const choose = async () => {
    const ok = await confirm(`Make ${p.label} the destination?`, 'It becomes the trip’s destination, with its photo and time zone. You can change it in the trip’s settings.', 'Make it the destination');
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const patch: Parameters<typeof updateTrip>[1] = { destination: p.label.slice(0, 80), destination_lat: p.lat, destination_lng: p.lng };
      const zone = p.lat != null ? timeZoneAt(p.lat, p.lng) : null;
      if (zone && zone !== trip.timezone) patch.timezone = zone;
      await updateTrip(trip.id, patch);
      if (!trip.place_photo_off) await refreshPlacePhoto({ ...trip, destination: patch.destination ?? null }).catch(() => null);
      await Promise.all([qc.invalidateQueries({ queryKey: keys.trip(trip.id) }), qc.invalidateQueries({ queryKey: keys.trips })]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const parts = (['travel', 'night', 'day'] as const)
    .filter((k) => p[k] !== null)
    .map((k) => `${PART_LABEL[k]} ${money(p[k]!)}`);
  return (
    <View
      testID={`compare-place-${p.label}`}
      style={{ flexGrow: 1, flexBasis: 260, gap: space.xs, padding: space.md, borderRadius: radius.md, borderWidth: p.leading ? 2 : 1, borderColor: p.leading ? t.primary : t.border, backgroundColor: t.surface }}>
      <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
        <Text variant="label" style={{ flex: 1 }} numberOfLines={2}>{p.label}</Text>
        {p.leading && x.voted > 0 ? (
          <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: t.primarySoft }}>
            <Text variant="caption" color={t.primary} style={{ fontWeight: '700' }}>{x.consensus === 'tied' ? 'Tied' : 'Leads'}</Text>
          </View>
        ) : null}
      </Row>
      <Text variant="caption" muted testID={`compare-votes-${p.label}`}>
        {`${p.points} ${p.points === 1 ? 'point' : 'points'} · ${p.firsts} first ${p.firsts === 1 ? 'choice' : 'choices'}${p.myRank ? ` · your #${p.myRank}` : ''}`}
      </Text>

      {p.perPerson !== null ? (
        <View testID={`compare-total-${p.label}`}>
          <Text>
            <Text variant="money">{`about ${money(p.perPerson)}`}</Text>
            <Text muted>{' each'}</Text>
          </Text>
          {p.missing.length ? <Text variant="caption" muted>{`Not counted yet: ${p.missing.map((k) => PART_LABEL[k]).join(', ')} (nobody has estimated it)`}</Text> : null}
          {p.vsBudget !== null ? (
            <Text variant="caption" color={p.vsBudget < 0 ? t.warning : t.success} style={{ fontWeight: '600' }} testID={`compare-budget-${p.label}`}>
              {p.vsBudget < 0 ? `⚠ ${money(-p.vsBudget)} over the budget each` : `✓ fits the budget, ${money(p.vsBudget)} to spare each`}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text variant="caption" muted>No estimates yet.</Text>
      )}
      {parts.length || p.hours !== null ? (
        <Text variant="caption" muted testID={`compare-parts-${p.label}`}>
          {[...parts, p.hours !== null ? `about ${p.hours} h to get there` : null].filter(Boolean).join(' · ')}
          {p.estimates > 1 ? ` (the middle of ${p.estimates} estimates)` : ''}
        </Text>
      ) : null}
      {p.by.length ? (
        <Text variant="caption" faint testID={`compare-by-${p.label}`}>
          {`Estimated by ${p.by.map((b) => `${b.name} (${formatDate(b.updatedAt.slice(0, 10))}${b.note ? `: “${b.note}”` : ''})`).join(', ')}`}
        </Text>
      ) : null}

      {editing ? (
        <EstimateForm optionId={p.id} tripId={trip.id} base={base} mine={mine} onDone={() => setEditing(false)} label={p.label} />
      ) : (
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {canEstimate ? (
            <Button title={mine ? 'Change your estimate' : 'Add your estimate'} small kind="secondary" onPress={() => setEditing(true)} testID={`compare-estimate-${p.label}`} />
          ) : null}
          {p.guideUrl ? <Button title="Wikivoyage guide" small kind="ghost" icon="link" onPress={() => void Linking.openURL(p.guideUrl!)} testID={`compare-guide-${p.label}`} /> : null}
        </Row>
      )}
      {canChoose && p.leading && !chosen && x.consensus !== 'tied' ? (
        <Button title="Make it our destination" small onPress={choose} loading={busy} testID={`compare-choose-${p.label}`} style={{ alignSelf: 'flex-start' }} />
      ) : null}
      {chosen ? <Text variant="caption" color={t.success} style={{ fontWeight: '600' }} testID={`compare-chosen-${p.label}`}>✓ The trip’s destination</Text> : null}
      {error ? <Text variant="caption" color={t.danger}>{error}</Text> : null}
    </View>
  );
}

function EstimateForm({ optionId, tripId, base, mine, onDone, label }: { optionId: string; tripId: string; base: string; mine: DestinationEstimate | null; onDone: () => void; label: string }) {
  const qc = useQueryClient();
  const toInput = (m: number | null) => (m == null ? '' : minorToInput(m, base));
  const [travel, setTravel] = useState(toInput(mine?.travel_minor ?? null));
  const [night, setNight] = useState(toInput(mine?.night_minor ?? null));
  const [day, setDay] = useState(toInput(mine?.day_minor ?? null));
  const [hours, setHours] = useState(mine?.travel_hours != null ? String(mine.travel_hours) : '');
  const [note, setNote] = useState(mine?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = (text: string): number | null | undefined => {
    if (!text.trim()) return null;
    const v = parseAmount(text, base);
    return v === null || v < 0 ? undefined : v;
  };
  const save = async (clear = false) => {
    setError(null);
    const e = clear
      ? { travel: null, night: null, day: null, hours: null, note: null }
      : { travel: amount(travel), night: amount(night), day: amount(day), hours: hours.trim() ? Number(hours.replace(',', '.')) : null, note: note.trim() || null };
    const { travel: tr, night: ni, day: da } = e;
    if (tr === undefined || ni === undefined || da === undefined) return setError(`Enter amounts in ${base}, like 120.`);
    if (e.hours !== null && (!Number.isFinite(e.hours) || e.hours < 0 || e.hours > 72)) return setError('Hours to get there: a number from 0 to 72.');
    setBusy(true);
    try {
      await setDestinationEstimate(optionId, { travel: tr, night: ni, day: da, hours: e.hours, note: e.note });
      await qc.invalidateQueries({ queryKey: keys.destinationEstimates(tripId) });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={space.sm} testID={`estimate-form-${label}`}>
      <Text variant="caption" muted>{`Your guesses, per person, in ${base}. Leave out what you don’t know.`}</Text>
      <Field label="Getting there and back" value={travel} onChangeText={setTravel} keyboardType="decimal-pad" placeholder="120" testID="estimate-travel" />
      <Row gap={space.sm}>
        <Field label="A night’s stay" value={night} onChangeText={setNight} keyboardType="decimal-pad" placeholder="60" style={{ flex: 1 }} testID="estimate-night" />
        <Field label="A day’s spending" value={day} onChangeText={setDay} keyboardType="decimal-pad" placeholder="45" style={{ flex: 1 }} testID="estimate-day" />
      </Row>
      <Field label="Hours to get there" value={hours} onChangeText={setHours} keyboardType="decimal-pad" placeholder="2.5" testID="estimate-hours" />
      <Field label="Note (where it’s from)" value={note} onChangeText={setNote} placeholder="Flights from Bristol in May" maxLength={200} testID="estimate-note" />
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        <Button title="Save" small onPress={() => save()} loading={busy} testID="estimate-save" />
        {mine ? <Button title="Remove mine" small kind="ghost" onPress={() => save(true)} /> : null}
        <Button title="Cancel" small kind="ghost" onPress={onDone} />
      </Row>
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Stack>
  );
}
