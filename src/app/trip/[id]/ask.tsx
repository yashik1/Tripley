/**
 * Ask about this trip. First a trip check worked out on this device, without
 * AI (src/lib/trip-check.ts): what's still open, each with a link to where
 * it's sorted out. Then, when the AI helpers are on, a question for the AI
 * (supabase/functions/trip-copilot), which reads only what you can see on the
 * trip and answers with at most five suggested stops. The AI changes nothing:
 * a suggestion goes into the plan only if you add it, after a confirmation.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Banner, Button, Card, Chip, Field, Loading, LoadError, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { AI_BETA, AI_BETA_NOTE, AI_WAIT_HINT } from '@/lib/ai-access';
import { addItineraryItemOnce, askTrip, ScanError, type TripAnswer, type TripSuggestion } from '@/lib/api';
import { budgetInsights } from '@/lib/budget-insights';
import { confirm } from '@/lib/confirm';
import { formatMoney } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { newClientId } from '@/lib/ids';
import { keys, useAccount, useAiAccess, useBills, useBookings, useItinerary } from '@/lib/queries';
import { localNow } from '@/lib/timeline';
import { tripCheck, type TripCheckItem } from '@/lib/trip-check';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { space, useTheme } from '@/theme';

const EXAMPLES = ['What’s left to book?', 'What could we do on a free day?', 'Are we on budget?', 'What has the group decided?'];
const QUESTION_MAX = 300;

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AskTrip() {
  const id = useTripId();
  const t = useTheme();
  const qc = useQueryClient();
  const { trip, members, loading, error: tripError, refetch, active } = useTripData(id);
  const account = useAccount();
  const ai = useAiAccess();
  const itinerary = useItinerary(id);
  const bookings = useBookings(id);
  const bills = useBills(id);
  const [openedAt] = useState(() => Date.now());
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [answer, setAnswer] = useState<(TripAnswer & { ids: string[] }) | null>(null);
  const [done, setDone] = useState<Record<number, 'added' | 'dismissed'>>({});
  const [busy, setBusy] = useState<'ask' | number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lists = [itinerary, bookings, bills];
  const listsReady = lists.every((q) => q.data !== undefined);
  const check = useMemo(() => {
    if (!trip || !itinerary.data || !bookings.data || !bills.data) return null;
    const base = trip.base_currency;
    const today = localNow(trip.timezone, openedAt).day;
    const insights = budgetInsights({
      bills: bills.data,
      budget: trip.budget_minor ?? null,
      members: members.length,
      startsOn: trip.starts_on,
      endsOn: trip.ends_on,
      today,
      base,
      myShare: 0,
      stops: [],
      notGoing: new Set(),
    });
    const vs = insights.pace?.vsBudget ?? null;
    return tripCheck({
      trip,
      today,
      items: itinerary.data,
      bookings: bookings.data,
      money: { budget: trip.budget_minor ?? null, spent: bills.data.reduce((a, b) => a + b.total_base_minor, 0), paceOver: vs !== null && vs < 0 ? -vs : null },
      formatMoney: (m) => formatMoney(m, base),
      dayLabel: formatDate,
    });
  }, [trip, itinerary.data, bookings.data, bills.data, members.length, openedAt]);

  if (tripError && !trip) return <LoadError what="this trip" error={tripError} onRetry={() => void refetch()} />;
  if (loading || !trip) return <Loading />;

  // The oldest of the lists the check was worked out from: it's as fresh as that.
  const checkedAt = Math.min(...lists.map((q) => q.dataUpdatedAt || openedAt));
  const failed = lists.find((q) => q.error && q.data === undefined);
  const go = (to: TripCheckItem['to']) => router.push(`/trip/${id}/${to}` as Href);

  const ask = async () => {
    const q = question.trim();
    if (q.length < 3) return;
    setBusy('ask');
    setError(null);
    try {
      const res = await askTrip(id, q, newClientId());
      setAnswer({ ...res.answer, ids: res.answer.suggestions.map(() => newClientId()) });
      setAsked(q);
      setDone({});
    } catch (e) {
      setError(e instanceof ScanError ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const add = async (s: TripSuggestion, i: number) => {
    const at = [formatDate(s.day), s.starts_at && (s.ends_at ? `${s.starts_at}–${s.ends_at}` : s.starts_at)].filter(Boolean).join(', ');
    if (!(await confirm(`Add “${s.title}” to the plan?`, `${at}. Everyone on the trip will see it, and you can change or remove it later.`, 'Add to plan'))) return;
    setBusy(i);
    setError(null);
    try {
      // One id per suggestion, so trying again can't add it twice.
      await addItineraryItemOnce(
        id,
        { day: s.day, title: s.title, starts_at: s.starts_at, ends_at: s.ends_at, place_name: s.place_name, address: null, lat: null, lng: null, notes: s.why },
        answer!.ids[i],
      );
      await qc.invalidateQueries({ queryKey: keys.itinerary(id) });
      setDone((d) => ({ ...d, [i]: 'added' }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Stack gap={space.xs}>
        <Text variant="title">Ask about this trip</Text>
        <Text muted>What’s still open, and answers about your plan, bookings, money and what the group decided.</Text>
      </Stack>

      {/* The trip check: no AI, worked out here from what you can see. */}
      <Stack gap={space.sm}>
        <SectionTitle>Trip check</SectionTitle>
        {failed ? (
          <Banner tone="danger" title="Couldn't load the whole trip" action={<Button title="Try again" small kind="secondary" icon="refresh" onPress={() => lists.forEach((q) => void q.refetch())} testID="load-retry" />}>
            {errorMessage(failed.error)}
          </Banner>
        ) : !listsReady || !check ? (
          <Loading />
        ) : (
          <Card testID="trip-check">
            {check.items.length === 0 ? (
              <Row gap={space.sm}>
                <Icon name="check" size={18} color={t.success} />
                <Text variant="label" style={{ flex: 1 }} testID="trip-check-clear">
                  {check.phase === 'after' ? 'This trip has ended. Nothing left to sort out here.' : 'Nothing open that you can see. Dates, plan, places to stay and budget look covered.'}
                </Text>
              </Row>
            ) : (
              check.items.map((item) => (
                <View key={item.key} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }} testID={`trip-check-${item.key}`}>
                  <Icon name="flag" size={18} color={t.warning} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label">{item.title}</Text>
                    <Text variant="caption" muted>{item.detail}</Text>
                  </View>
                  <Button title="Open" kind="ghost" small onPress={() => go(item.to)} testID={`trip-check-open-${item.key}`} />
                </View>
              ))
            )}
            <Text variant="caption" faint testID="trip-check-asof">
              {`Worked out on this device, without AI, from the trip as loaded at ${clock(checkedAt)}. Only counts what you can see: a friend’s private booking isn’t included.`}
            </Text>
          </Card>
        )}
      </Stack>

      {/* Asking the AI */}
      <Stack gap={space.sm}>
        <SectionTitle>{`Ask the AI · ${AI_BETA}`}</SectionTitle>
        {account.isLoading ? (
          <Loading />
        ) : ai.plan === 'off' ? (
          <Banner tone="info" icon="sparkles" title="The AI is switched off for now">
            The trip check above still works, and so does everything else on the trip.
          </Banner>
        ) : !ai.canUse ? (
          <>
            <Banner tone="info" icon="sparkles" title="Asking the AI is part of Tripley Pro">
              The trip check above is free for everyone.
            </Banner>
            <Button title="See Tripley Pro" onPress={() => router.push('/pro')} testID="ask-pro" />
          </>
        ) : (
          <>
            <Field
              label="Your question"
              value={question}
              onChangeText={setQuestion}
              placeholder="What could we do on Saturday afternoon?"
              maxLength={QUESTION_MAX}
              multiline
              testID="ask-question"
            />
            <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
              {EXAMPLES.map((e) => (
                <Chip key={e} label={e} selected={question === e} onPress={() => setQuestion(e)} testID={`ask-example-${EXAMPLES.indexOf(e)}`} />
              ))}
            </Row>
            <Button title="Ask" icon="sparkles" onPress={ask} loading={busy === 'ask'} disabled={question.trim().length < 3 || busy !== null} testID="ask-send" />
            <Text variant="caption" faint testID="ask-privacy">
              {`Uses one of your ${ai.monthly} AI requests this month. The AI reads the trip’s dates, budget and plan from today, bookings shared with the group (no booking codes, addresses or documents), spending by category, the bucket list and polls. Not anyone’s name, location, private bookings or documents. It can’t book, pay, message anyone or change the trip.`}
            </Text>
            <Text variant="caption" faint>{AI_BETA_NOTE}</Text>
            {busy === 'ask' ? (
              <Text variant="caption" faint testID="ask-wait">
                {AI_WAIT_HINT}
              </Text>
            ) : null}
          </>
        )}
      </Stack>

      {error ? (
        <Banner tone="danger" title="Couldn't finish that">
          {`${error} The trip check above doesn’t need the AI.`}
        </Banner>
      ) : null}

      {answer ? (
        <Stack gap={space.sm} testID="ask-answer">
          <Card>
            <Row gap={space.sm}>
              <Icon name="sparkles" size={18} color={t.primary} />
              <Text variant="label" color={t.primary}>{`AI answer · ${AI_BETA}`}</Text>
            </Row>
            <Text variant="caption" muted>{`“${asked}”`}</Text>
            <Text testID="ask-answer-text">{answer.answer}</Text>
            <Text variant="caption" faint testID="ask-answer-asof">
              {`Based on your trip as of ${when(answer.as_of)}: the plan, shared bookings, bills, bucket list and polls. Check anything important before you rely on it.`}
            </Text>
          </Card>
          {answer.suggestions.map((s, i) =>
            done[i] === 'dismissed' ? null : (
              <Card key={answer.ids[i]} testID={`ask-suggestion-${i}`}>
                <Text variant="caption" color={t.warning} style={{ fontWeight: '600' }}>
                  {done[i] === 'added' ? 'Suggestion · added to the plan, not booked' : 'Suggestion · not in the plan, not booked'}
                </Text>
                <Text variant="label">{s.title}</Text>
                <Text variant="caption" muted>
                  {[formatDate(s.day), s.starts_at && (s.ends_at ? `${s.starts_at}–${s.ends_at}` : s.starts_at), s.place_name].filter(Boolean).join(' · ')}
                </Text>
                {s.why ? <Text variant="caption">{s.why}</Text> : null}
                {done[i] === 'added' ? null : (
                  <Row gap={space.sm}>
                    {active ? <Button title="Add to plan" icon="add" small onPress={() => void add(s, i)} loading={busy === i} disabled={busy !== null} testID={`ask-add-${i}`} /> : null}
                    <Button title="Dismiss" kind="ghost" small onPress={() => setDone((d) => ({ ...d, [i]: 'dismissed' }))} disabled={busy === i} testID={`ask-dismiss-${i}`} />
                  </Row>
                )}
              </Card>
            ),
          )}
        </Stack>
      ) : null}
    </Screen>
  );
}
