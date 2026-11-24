/**
 * Safety: local emergency numbers (Wikidata, credited, "check locally"),
 * "Everyone OK?" check-ins, and your own safety card (contact, insurance,
 * medical notes), private unless you share it with the group.
 * Tripley isn't an emergency service, and the page says so first.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Linking, Switch, View } from 'react-native';

import { Banner, Button, Card, Field, LoadError, Loading, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { answerCheckin, requestCheckin, saveMySafety, type SafetyInput } from '@/lib/api';
import { emergencyNumbers, telLink } from '@/lib/emergency';
import { errorMessage } from '@/lib/errors';
import { formatDate, timeAgo } from '@/lib/format';
import { keys, useLatestCheckin, useSafetyCards } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import type { SafetyCard } from '@/lib/types';
import { space, useTheme } from '@/theme';

export default function Safety() {
  const id = useTripId();
  const { trip, members, me, nameOf } = useTripData(id);
  const cards = useSafetyCards(id);
  if (cards.error && cards.data === undefined) return <LoadError what="the safety card" error={cards.error} onRetry={() => void cards.refetch()} />;
  if (!trip || cards.isLoading) return <Loading />;
  const mine = cards.data?.find((c) => c.user_id === me) ?? null;
  const shared = (cards.data ?? []).filter((c) => c.user_id !== me && c.shared);
  return (
    <Screen>
      <Banner tone="warning" icon="shield" title="Tripley isn’t an emergency service">
        In an emergency, call the local emergency number. Tripley can’t call for help or see where you are unless you share your location.
      </Banner>
      {trip.destination ? <EmergencyNumbers destination={trip.destination} /> : <Text muted>Add the trip’s destination to see its emergency numbers.</Text>}
      <CheckIns tripId={id} me={me} memberIds={members.map((m) => m.user_id)} nameOf={nameOf} />
      {/* Not keyed on the saved card: saving would remount the form and lose "Saved." */}
      <MyCard tripId={id} card={mine} />
      {shared.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Shared with the group</SectionTitle>
          {shared.map((c) => (
            <SharedCard key={c.user_id} card={c} name={nameOf(c.user_id)} />
          ))}
        </Stack>
      ) : null}
    </Screen>
  );
}

function EmergencyNumbers({ destination }: { destination: string }) {
  const t = useTheme();
  const info = useQuery({
    queryKey: keys.emergency(destination),
    queryFn: () => emergencyNumbers(destination, (u) => fetch(u)),
    staleTime: 7 * 86_400_000,
    retry: 1,
  });
  return (
    <Card testID="emergency-numbers">
      <Text variant="heading">Emergency numbers</Text>
      {info.isLoading ? <Text muted>Looking them up…</Text> : null}
      {info.error && !info.data ? <Text muted>Couldn’t look them up (no connection?). In the EU and many other countries, 112 works.</Text> : null}
      {info.data === null ? <Text muted>Wikidata has no emergency number for {destination.split(',')[0]}. Check locally when you arrive.</Text> : null}
      {info.data ? (
        <>
          <Text muted>{info.data.country}</Text>
          {info.data.numbers.map((n) => (
            <Row key={n.number} gap={space.sm} style={{ alignItems: 'center' }}>
              <Text variant="title" style={{ minWidth: 72 }} testID={`emergency-${n.number}`}>
                {n.number}
              </Text>
              <Text muted style={{ flex: 1 }}>{n.uses.length ? n.uses.join(', ') : 'Emergency'}</Text>
              <Button title="Call" icon="phone" small kind="secondary" onPress={() => void Linking.openURL(telLink(n.number))} />
            </Row>
          ))}
          <Text variant="caption" faint>
            From{' '}
            <Text variant="caption" color={t.primary} onPress={() => void Linking.openURL(info.data!.source)}>
              Wikidata
            </Text>{' '}
            (CC0), {formatDate(info.data.fetchedAt.slice(0, 10))}. Numbers change: check locally, at your hotel or with your embassy.
          </Text>
        </>
      ) : null}
    </Card>
  );
}

function CheckIns({ tripId, me, memberIds, nameOf }: { tripId: string; me: string; memberIds: string[]; nameOf: (id: string) => string }) {
  const t = useTheme();
  const qc = useQueryClient();
  const latest = useLatestCheckin(tripId);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // The time, a minute at a time, so a check-in closes on screen when it closes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const req = latest.data;
  const open = !!req && Date.parse(req.closes_at) > now;
  const answers = new Map((req?.trip_checkins ?? []).map((a) => [a.user_id, a]));
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: keys.checkin(tripId) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card testID="checkins">
      <Text variant="heading">Everyone OK?</Text>
      {open ? (
        <>
          <Text muted>
            {req!.requested_by === me ? 'You asked' : `${nameOf(req!.requested_by ?? '')} asked`} {timeAgo(req!.created_at)}
            {req!.message ? `: “${req!.message}”` : ''}
          </Text>
          {memberIds.map((u) => {
            const a = answers.get(u);
            return (
              <Row key={u} gap={space.sm}>
                <Text style={{ flex: 1 }}>{nameOf(u)}</Text>
                <Text color={a?.status === 'need_help' ? t.danger : a ? t.success : t.textMuted} testID={`checkin-${u === me ? 'me' : nameOf(u)}`}>
                  {a ? (a.status === 'safe' ? '✓ Safe' : `⚠️ Needs help${a.note ? `: ${a.note}` : ''}`) : 'Not yet'}
                </Text>
              </Row>
            );
          })}
          <Field label="A note (optional)" value={note} onChangeText={setNote} maxLength={200} placeholder="At the hotel" testID="checkin-note" />
          <Row gap={space.sm}>
            <Button title="I’m safe" icon="check" small loading={busy === 'safe'} onPress={() => run('safe', () => answerCheckin(req!.id, 'safe', note.trim() || null))} style={{ flex: 1 }} testID="checkin-safe" />
            <Button title="I need help" kind="danger" small loading={busy === 'help'} onPress={() => run('help', () => answerCheckin(req!.id, 'need_help', note.trim() || null))} style={{ flex: 1 }} testID="checkin-help" />
          </Row>
          <Text variant="caption" faint>Open until {new Date(req!.closes_at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}. “I need help” tells everyone on the trip at once.</Text>
        </>
      ) : (
        <>
          <Text muted>Ask everyone to tap “I’m safe”, after a night out or when plans change. Everyone on the trip is told.</Text>
          <Button title="Ask everyone to check in" icon="bell" small loading={busy === 'ask'} onPress={() => run('ask', () => requestCheckin(tripId, null))} testID="checkin-ask" />
        </>
      )}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}

function MyCard({ tripId, card }: { tripId: string; card: SafetyCard | null }) {
  const t = useTheme();
  const qc = useQueryClient();
  const [f, setF] = useState<SafetyInput>({
    contact_name: card?.contact_name ?? null,
    contact_phone: card?.contact_phone ?? null,
    insurer: card?.insurer ?? null,
    policy_number: card?.policy_number ?? null,
    assistance_phone: card?.assistance_phone ?? null,
    medical_notes: card?.medical_notes ?? null,
    shared: card?.shared ?? false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<SafetyInput>) => {
    setSaved(false);
    setF({ ...f, ...patch });
  };
  const text = (k: keyof SafetyInput) => (v: string) => set({ [k]: v || null } as Partial<SafetyInput>);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveMySafety(tripId, f);
      await qc.invalidateQueries({ queryKey: keys.safety(tripId) });
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card testID="safety-card">
      <Text variant="heading">Your safety card</Text>
      <Field label="Emergency contact" value={f.contact_name ?? ''} onChangeText={text('contact_name')} maxLength={80} placeholder="Name" testID="safety-contact-name" />
      <Field label="Their phone" value={f.contact_phone ?? ''} onChangeText={text('contact_phone')} maxLength={40} keyboardType="phone-pad" placeholder="+44 20 7946 0000" testID="safety-contact-phone" />
      <Field label="Travel insurance" value={f.insurer ?? ''} onChangeText={text('insurer')} maxLength={80} placeholder="Insurer" testID="safety-insurer" />
      <Row gap={space.md} align="flex-start">
        <Field label="Policy number" value={f.policy_number ?? ''} onChangeText={text('policy_number')} maxLength={60} style={{ flex: 1 }} testID="safety-policy" />
        <Field label="Assistance line" value={f.assistance_phone ?? ''} onChangeText={text('assistance_phone')} maxLength={40} keyboardType="phone-pad" style={{ flex: 1 }} testID="safety-assistance" />
      </Row>
      <Field label="Medical notes (optional)" value={f.medical_notes ?? ''} onChangeText={text('medical_notes')} maxLength={500} multiline placeholder="Allergies, medication, blood type" testID="safety-medical" />
      <Row gap={space.md}>
        <View style={{ flex: 1 }}>
          <Text variant="label">Share with the group</Text>
          <Text variant="caption" muted>{f.shared ? 'Everyone on the trip can see this card.' : 'Only you can see this card.'}</Text>
        </View>
        <Switch value={f.shared} onValueChange={(v) => set({ shared: v })} trackColor={{ true: t.primary, false: t.border }} testID="safety-share" />
      </Row>
      <Button title="Save" icon="check" onPress={save} loading={busy} testID="safety-save" />
      {saved ? <Text variant="caption" color={t.success}>Saved.</Text> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}

function SharedCard({ card, name }: { card: SafetyCard; name: string }) {
  const rows = (
    [
      ['Emergency contact', [card.contact_name, card.contact_phone].filter(Boolean).join(' · ')],
      ['Insurance', [card.insurer, card.policy_number && `policy ${card.policy_number}`, card.assistance_phone && `assistance ${card.assistance_phone}`].filter(Boolean).join(' · ')],
      ['Medical notes', card.medical_notes],
    ] as const
  ).filter(([, v]) => !!v);
  return (
    <Card testID={`safety-shared-${name}`}>
      <Text variant="label">{name}</Text>
      {rows.map(([label, value]) => (
        <View key={label}>
          <Text variant="caption" muted>{label}</Text>
          <Text>{value}</Text>
        </View>
      ))}
    </Card>
  );
}
