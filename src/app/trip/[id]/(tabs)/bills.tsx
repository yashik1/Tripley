import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { BudgetCard } from '@/components/BudgetCard';
import { BudgetInsights } from '@/components/BudgetInsights';
import { Icon } from '@/components/Icon';
import { MoneySwitch } from '@/components/MoneySwitch';
import { SpendingChart } from '@/components/SpendingChart';
import { paidPerMember, spendPerMember, type ShareRow } from '@/lib/balances';
import { budgetInsights } from '@/lib/budget-insights';
import { Avatar, Banner, Button, Card, EmptyState, QueryError, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { formatMoney } from '@/lib/currency';
import { formatDate, timeAgo } from '@/lib/format';
import { discardQueuedBill, flushOutbox, retryQueuedBill, useOutbox } from '@/lib/outbox';
import { keys, useBills, useItinerary, useRsvps } from '@/lib/queries';
import { localNow } from '@/lib/timeline';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { space, tints, useTheme } from '@/theme';

/** Each person's share of each bill, from the bill list (no extra request). */
function toShareRows(bills: { id: string; title: string; paid_by: string; bill_shares: { user_id: string; amount_base_minor: number }[] }[]): ShareRow[] {
  return bills.flatMap((b) =>
    b.bill_shares.map((s) => ({ billId: b.id, billTitle: b.title, paidBy: b.paid_by, userId: s.user_id, amountBaseMinor: s.amount_base_minor })),
  );
}

const PAGE = 40;

export default function BillsTab() {
  // Long trips have hundreds of bills: render them a page at a time (cheap on slower phones).
  const [shown, setShown] = useState(PAGE);
  const id = useTripId();
  const t = useTheme();
  const { trip, me, nameOf, byId, members, isOrganizer } = useTripData(id);
  const bills = useBills(id);
  const itinerary = useItinerary(id);
  const rsvps = useRsvps(id);
  const [openedAt] = useState(() => Date.now());
  const qc = useQueryClient();
  const waiting = useOutbox(me, id);
  const base = trip?.base_currency ?? 'USD';
  const syncNow = async () => {
    await flushOutbox(me);
    await Promise.all([qc.invalidateQueries({ queryKey: keys.bills(id) }), qc.invalidateQueries({ queryKey: keys.shares(id) })]);
  };
  const list = useMemo(() => bills.data ?? [], [bills.data]);
  const total = list.reduce((a, b) => a + b.total_base_minor, 0);
  const spendRows = useMemo(() => {
    const rows = toShareRows(list);
    const paid = paidPerMember(rows);
    const share = spendPerMember(rows);
    return members
      .map((m) => ({ userId: m.user_id, name: m.profile.display_name || 'Friend', url: m.profile.avatar_url, paid: paid.get(m.user_id) ?? 0, share: share.get(m.user_id) ?? 0 }))
      .filter((r) => r.paid || r.share);
  }, [list, members]);
  const mine = list.reduce((a, b) => a + (b.bill_shares.find((s) => s.user_id === me)?.amount_base_minor ?? 0), 0);
  const today = localNow(trip?.timezone, openedAt).day;
  const insights = useMemo(
    () =>
      trip
        ? budgetInsights({
            bills: list,
            budget: trip.budget_minor ?? null,
            members: members.length,
            startsOn: trip.starts_on,
            endsOn: trip.ends_on,
            today,
            base,
            myShare: mine,
            stops: itinerary.data ?? [],
            notGoing: new Set((rsvps.data ?? []).filter((r) => r.user_id === me && r.status === 'not_going').map((r) => r.item_id)),
          })
        : null,
    [trip, list, members.length, today, base, mine, itinerary.data, rsvps.data, me],
  );

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={bills.isRefetching} onRefresh={() => { bills.refetch(); }} />}
      footer={<Button title="Add a bill" icon="add" onPress={() => router.push(`/trip/${id}/bill/new`)} testID="add-bill" />}>
      <MoneySwitch tripId={id} value="bills" />
      {list.length > 0 ? (
        // The two totals, as stickers stuck on side by side.
        <Row gap={space.md} style={{ paddingVertical: space.xs }}>
          <MoneySticker label="Trip total" amount={formatMoney(total, base)} soft={tints(t)[3].soft} tilt={-1.5} />
          <MoneySticker label="Your share" amount={formatMoney(mine, base)} soft={tints(t)[1].soft} tilt={1.5} />
        </Row>
      ) : null}
      {trip ? <BudgetCard trip={trip} bills={list} members={members.length} isOrganizer={isOrganizer} /> : null}
      {insights ? <BudgetInsights insights={insights} base={base} today={today} /> : null}
      {list.length > 0 && spendRows.length > 1 ? (
        <Card testID="spending-chart">
          <Text variant="heading">Who paid, whose share</Text>
          <SpendingChart rows={spendRows} currency={base} me={me} />
        </Card>
      ) : null}

      {waiting.length > 0 ? (
        <Stack gap={space.sm}>
          <Banner
            tone={waiting.some((w) => w.error) ? 'warning' : 'info'}
            icon="cloudOff"
            title={`${waiting.length} ${waiting.length === 1 ? 'bill' : 'bills'} saved on this device`}
            action={<Button title="Sync now" small kind="secondary" onPress={syncNow} testID="sync-now" />}>
            They&apos;re sent as soon as you&apos;re back online, and only once.
          </Banner>
          {waiting.map((w) => (
            <Card key={w.clientId} style={{ borderStyle: 'dashed' }}>
              <Row gap={space.md}>
                <Icon name="cloudOff" size={22} color={w.error ? t.warning : t.textFaint} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: '600' }} numberOfLines={1} testID="queued-bill">{w.title}</Text>
                  <Text variant="caption" color={w.error ? t.warning : t.textMuted}>
                    {w.error ? `Couldn’t save: ${w.error}` : `Waiting to sync · added ${timeAgo(w.queuedAt)}`}
                  </Text>
                </View>
                <Text variant="money">{formatMoney(w.totalMinor, w.currency)}</Text>
              </Row>
              {w.error ? (
                <Row gap={space.sm}>
                  <Button title="Try again" small onPress={async () => { await retryQueuedBill(w.clientId); await syncNow(); }} />
                  <Button title="Discard" small kind="ghost" onPress={() => discardQueuedBill(w.clientId)} />
                </Row>
              ) : null}
            </Card>
          ))}
        </Stack>
      ) : null}

      <QueryError what="the bills" query={bills} />
      {bills.isLoading || (bills.error && !bills.data) ? null : list.length === 0 ? (
        <EmptyState
          icon="bills"
          title="No bills yet. Enjoy it while it lasts!"
          body="Whoever pays adds the bill and taps who had what. Tripley does the maths, no calculator needed."
        />
      ) : (
        <Stack gap={space.sm}>
          <SectionTitle>Bills</SectionTitle>
          {list.slice(0, shown).map((b) => {
            const myShare = b.bill_shares.find((s) => s.user_id === me)?.amount_base_minor ?? 0;
            const payer = byId.get(b.paid_by);
            return (
              <Card key={b.id} onPress={() => router.push(`/trip/${id}/bill/${b.id}`)}>
                <Row gap={space.md} align="flex-start">
                  <Avatar id={b.paid_by} name={payer?.profile.display_name ?? '?'} url={payer?.profile.avatar_url} size={36} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontWeight: '600' }} numberOfLines={1}>{b.title}</Text>
                    <Text variant="caption" muted>
                      {b.kitty_id ? '💵 From the kitty' : `${nameOf(b.paid_by)} paid`} · {formatDate(b.bill_date)}
                      {b.source === 'ai' ? ' · scanned' : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text variant="money">{formatMoney(b.total_minor, b.currency)}</Text>
                    {b.paid_by === me ? (
                      <Text variant="caption" color={t.success}>You paid</Text>
                    ) : myShare > 0 ? (
                      <Text variant="caption" color={t.danger}>Your share {formatMoney(myShare, base)}</Text>
                    ) : (
                      <Text variant="caption" faint>Not involved</Text>
                    )}
                  </View>
                </Row>
              </Card>
            );
          })}
          {list.length > shown ? (
            <Button title={`Show ${Math.min(PAGE, list.length - shown)} more`} kind="secondary" small onPress={() => setShown((n) => n + PAGE)} testID="bills-more" style={{ alignSelf: 'flex-start' }} />
          ) : null}
        </Stack>
      )}
    </Screen>
  );
}

/** A total on a soft sticker: what it is, then the amount. */
function MoneySticker({ label, amount, soft, tilt }: { label: string; amount: string; soft: string; tilt: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        flex: 1, gap: 2, padding: space.md, borderRadius: 16, backgroundColor: soft, borderWidth: 3, borderColor: t.surface,
        boxShadow: '0px 4px 12px rgba(14,19,24,0.12)', transform: [{ rotate: `${tilt}deg` }],
      }}>
      <Text variant="caption" style={{ fontWeight: '600' }}>{label}</Text>
      <Text variant="money">{amount}</Text>
    </View>
  );
}
