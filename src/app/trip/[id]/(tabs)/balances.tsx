import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { MoneySwitch } from '@/components/MoneySwitch';
import { Avatar, Banner, Button, Card, EmptyState, ListRow, QueryError, Row, Screen, SectionTitle, Segmented, Stack, Text } from '@/components/ui';
import { remindToSettle, respondToSettlement, toSettlementRows, undoSettlement } from '@/lib/api';
import { computePairBalances, netPerMember, paidPerMember, simplifyDebts, spendPerMember, summarizeForUser } from '@/lib/balances';
import { formatMoney } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { exportFileName, tripCsv } from '@/lib/export';
import { timeAgo } from '@/lib/format';
import { keys, useBills, useSettlements, useShareRows } from '@/lib/queries';
import { saveTextFile } from '@/lib/save-file';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { useKittySummaries } from '@/lib/use-kitties';
import { space, useTheme } from '@/theme';

export default function BalancesTab() {
  const id = useTripId();
  const t = useTheme();
  const qc = useQueryClient();
  const { trip, me, nameOf, byId, members } = useTripData(id);
  const shares = useShareRows(id);
  const settlements = useSettlements(id);
  const bills = useBills(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const base = trip?.base_currency ?? 'USD';

  const pairs = useMemo(
    () => computePairBalances(shares.data ?? [], toSettlementRows(settlements.data ?? [])),
    [shares.data, settlements.data],
  );
  // The fewest payments that settle everyone (A owes B and B owes C: A pays C).
  const plan = useMemo(
    () => simplifyDebts(netPerMember(shares.data ?? [], toSettlementRows(settlements.data ?? []))),
    [shares.data, settlements.data],
  );
  const [view, setView] = useState<'fewest' | 'pairs' | null>(null);
  const shown = view ?? (plan.length < pairs.length ? 'fewest' : 'pairs');
  const mine = summarizeForUser(pairs, me);
  const others = pairs.filter((p) => p.from !== me && p.to !== me);
  const toConfirm = (settlements.data ?? []).filter((s) => s.to_user === me && s.status === 'paid');
  const history = (settlements.data ?? []).slice(0, 30);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: keys.settlements(id) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const avatarFor = (userId: string, size = 36) => {
    const m = byId.get(userId);
    return <Avatar id={userId} name={m?.profile.display_name ?? '?'} url={m?.profile.avatar_url} size={size} />;
  };

  const loading = shares.isLoading || settlements.isLoading;

  // Everything about the trip's money as a spreadsheet, with real names (not "You").
  const exportCsv = () =>
    act('export', async () => {
      if (!trip || !bills.data || !shares.data || !settlements.data) throw new Error('Still loading the bills. Try again in a moment.');
      const realName = (u: string) => byId.get(u)?.profile.display_name?.trim() || 'Former member';
      const rows = toSettlementRows(settlements.data);
      const at = new Date();
      const text = tripCsv({
        tripName: trip.name,
        base,
        exportedAt: at,
        people: members.map((m) => ({ id: m.user_id, name: realName(m.user_id) })),
        nameOf: realName,
        bills: bills.data,
        settlements: settlements.data,
        paid: paidPerMember(shares.data),
        spent: spendPerMember(shares.data),
        net: netPerMember(shares.data, rows),
        plan,
      });
      await saveTextFile(exportFileName(trip.name, at), text, 'text/csv');
    });

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={shares.isRefetching || settlements.isRefetching}
          onRefresh={() => {
            shares.refetch();
            settlements.refetch();
          }}
        />
      }>
      <MoneySwitch tripId={id} value="balances" />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <QueryError what="the bills" query={shares} />
      <QueryError what="the payments" query={settlements} />
      {loading || (shares.error && !shares.data) || (settlements.error && !settlements.data) ? null : (
        <Card style={{ alignItems: 'center' }}>
          <Text variant="caption" muted>
            {mine.netMinor > 0 ? 'Overall you are owed' : mine.netMinor < 0 ? 'Overall you owe' : 'You’re all square!'}
          </Text>
          <Text variant="title" color={mine.netMinor > 0 ? t.success : mine.netMinor < 0 ? t.danger : t.text} testID="net-balance">
            {formatMoney(Math.abs(mine.netMinor), base)}
          </Text>
          {mine.netMinor > 0 && mine.owed.length ? (
            <Button
              title="Remind who owes"
              icon="bell"
              kind="secondary"
              small
              loading={busy === 'remind'}
              onPress={() =>
                act('remind', async () => {
                  const n = await remindToSettle(id);
                  setNote(n ? `Reminded ${n === 1 ? 'one person' : `${n} people`}.` : 'Nobody owes money right now.');
                })
              }
              testID="remind-settle"
            />
          ) : null}
        </Card>
      )}
      {note ? <Banner tone="success">{note}</Banner> : null}

      <KittyLink tripId={id} base={base} />

      {toConfirm.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Confirm payments</SectionTitle>
          {toConfirm.map((s) => (
            <Card key={s.id}>
              <Row gap={space.md}>
                {avatarFor(s.from_user)}
                <View style={{ flex: 1 }}>
                  <Text>
                    <Text style={{ fontWeight: '600' }}>{nameOf(s.from_user)}</Text>
                    {s.kitty_role === 'contribution' ? ' says they put in the kitty ' : s.kitty_role === 'payout' ? ' says they gave you back from the kitty ' : ' says they paid you '}
                    <Text style={{ fontWeight: '600' }}>{formatMoney(s.amount_base_minor, base)}</Text>
                  </Text>
                  <Text variant="caption" muted>
                    {s.method ? `${s.method} · ` : ''}
                    {timeAgo(s.created_at)}
                  </Text>
                </View>
              </Row>
              <Row>
                <Button
                  title="Got it"
                  icon="check"
                  small
                  style={{ flex: 1 }}
                  loading={busy === `c${s.id}`}
                  onPress={() => act(`c${s.id}`, () => respondToSettlement(s.id, 'confirmed'))}
                />
                <Button
                  title="Not received"
                  kind="secondary"
                  small
                  style={{ flex: 1 }}
                  loading={busy === `d${s.id}`}
                  onPress={() => act(`d${s.id}`, () => respondToSettlement(s.id, 'disputed'))}
                />
              </Row>
            </Card>
          ))}
        </Stack>
      ) : null}

      {pairs.length > 0 ? (
        <Segmented
          value={shown}
          onChange={setView}
          options={[
            { value: 'fewest', label: `Fewest payments (${plan.length})` },
            { value: 'pairs', label: 'Person to person' },
          ]}
        />
      ) : null}

      {shown === 'fewest' && plan.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>{`Settle up in ${plan.length} ${plan.length === 1 ? 'payment' : 'payments'}`}</SectionTitle>
          <Card testID="settle-plan">
            {plan.map((p) => (
              <ListRow
                key={`${p.from}-${p.to}`}
                left={avatarFor(p.from === me ? p.to : p.from)}
                title={p.from === me ? `You pay ${nameOf(p.to)}` : p.to === me ? `${nameOf(p.from)} pays you` : `${nameOf(p.from)} pays ${nameOf(p.to)}`}
                right={
                  <Row gap={space.sm}>
                    <Text variant="money" color={p.from === me ? t.danger : p.to === me ? t.success : t.text}>{formatMoney(p.amountMinor, base)}</Text>
                    {p.from === me ? (
                      <Button title="Pay" small onPress={() => router.push(`/trip/${id}/settle/${p.to}?amount=${p.amountMinor}&dir=pay`)} testID={`plan-pay-${p.to}`} />
                    ) : p.to === me ? (
                      <Button title="Record" small kind="secondary" onPress={() => router.push(`/trip/${id}/settle/${p.from}?amount=${p.amountMinor}&dir=receive`)} testID={`plan-record-${p.from}`} />
                    ) : null}
                  </Row>
                }
              />
            ))}
          </Card>
          <Text variant="caption" faint>Everyone ends up square with fewer transfers. Switch to “Person to person” to see who owes whom from each bill.</Text>
        </Stack>
      ) : null}

      {shown === 'pairs' && mine.owes.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>You owe</SectionTitle>
          <Card>
            {mine.owes.map((p) => (
              <ListRow
                key={p.to}
                left={avatarFor(p.to)}
                title={nameOf(p.to)}
                subtitle={`${p.breakdown.filter((l) => l.kind === 'bill').length} bills`}
                right={
                  <Row gap={space.sm}>
                    <Text variant="money" color={t.danger}>{formatMoney(p.amountMinor, base)}</Text>
                    <Button title="Pay" small onPress={() => router.push(`/trip/${id}/settle/${p.to}`)} testID={`pay-${p.to}`} />
                  </Row>
                }
              />
            ))}
          </Card>
        </Stack>
      ) : null}

      {shown === 'pairs' && mine.owed.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Owed to you</SectionTitle>
          <Card>
            {mine.owed.map((p) => (
              <ListRow
                key={p.from}
                left={avatarFor(p.from)}
                title={nameOf(p.from)}
                subtitle="Tap to record a cash payment"
                onPress={() => router.push(`/trip/${id}/settle/${p.from}`)}
                right={<Text variant="money" color={t.success}>{formatMoney(p.amountMinor, base)}</Text>}
                chevron
              />
            ))}
          </Card>
        </Stack>
      ) : null}

      {!loading && pairs.length === 0 && toConfirm.length === 0 ? (
        <EmptyState icon="balances" title="Nothing to settle (yet)" body="When someone adds a bill, who owes whom shows up here." />
      ) : null}

      {shown === 'pairs' && others.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Between others</SectionTitle>
          <Card>
            {others.map((p) => (
              <ListRow
                key={`${p.from}-${p.to}`}
                left={avatarFor(p.from, 28)}
                title={`${nameOf(p.from)} owes ${nameOf(p.to)}`}
                right={<Text variant="money">{formatMoney(p.amountMinor, base)}</Text>}
              />
            ))}
          </Card>
        </Stack>
      ) : null}

      {history.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Payments</SectionTitle>
          <Card>
            {history.map((s) => (
              <ListRow
                key={s.id}
                title={`${nameOf(s.from_user)} → ${nameOf(s.to_user)}`}
                subtitle={`${
                  s.kitty_role === 'contribution' ? 'Cash into the kitty · ' : s.kitty_role === 'handover' ? 'Kitty handed over · ' : s.kitty_role === 'payout' ? 'Cash back from the kitty · ' : ''
                }${s.status === 'confirmed' ? 'Confirmed' : s.status === 'disputed' ? 'Not received' : 'Waiting for confirmation'} · ${timeAgo(s.created_at)}`}
                right={
                  <Row gap={space.sm}>
                    <Text variant="money" color={s.status === 'disputed' ? t.textFaint : t.text}>
                      {formatMoney(s.amount_base_minor, base)}
                    </Text>
                    {s.from_user === me && s.status === 'paid' ? (
                      <Button
                        title="Undo"
                        kind="ghost"
                        small
                        loading={busy === `u${s.id}`}
                        onPress={() => act(`u${s.id}`, () => undoSettlement(s.id))}
                      />
                    ) : null}
                  </Row>
                }
              />
            ))}
          </Card>
        </Stack>
      ) : null}

      {!loading && (bills.data?.length ?? 0) > 0 ? (
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          <Button title="Export to spreadsheet" icon="download" kind="secondary" small loading={busy === 'export'} disabled={!bills.data || !shares.data || !settlements.data} onPress={exportCsv} testID="export-csv" />
          <Button title="Activity log" icon="history" kind="ghost" small onPress={() => router.push(`/trip/${id}/activity`)} testID="balances-activity" />
        </Row>
      ) : null}
    </Screen>
  );
}

/** The group's cash kitty, or a way to start one. */
function KittyLink({ tripId, base }: { tripId: string; base: string }) {
  const t = useTheme();
  const { nameOf, me } = useTripData(tripId);
  const kitties = useKittySummaries(tripId).filter((k) => !k.kitty.closed_at);
  const k = kitties[0];
  return (
    <Pressable
      accessibilityRole="button"
      testID="open-kitty"
      onPress={() => router.push({ pathname: '/trip/[id]/kitty', params: { id: tripId } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
      <Card>
        <Row gap={space.md}>
          <Text style={{ fontSize: 22 }}>💵</Text>
          <View style={{ flex: 1 }}>
            <Text variant="label">{k ? k.kitty.name : 'Cash kitty'}</Text>
            <Text variant="caption" muted>
              {k
                ? `${formatMoney(k.summary.cashMinor, base)} with ${k.kitty.holder_id === me ? 'you' : nameOf(k.kitty.holder_id)}`
                : 'Pool cash with one person for taxis, tips and street food'}
            </Text>
          </View>
          <Icon name="chevron" size={18} color={t.textFaint} />
        </Row>
      </Card>
    </Pressable>
  );
}
