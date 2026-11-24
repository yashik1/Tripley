import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import { Avatar, Banner, Button, Card, Divider, ListRow, LoadError, Loading, Row, Screen, SectionTitle, Stack, Text } from '@/components/ui';
import { deleteBill, receiptUrl } from '@/lib/api';
import { describeAudit } from '@/lib/audit';
import { confirm } from '@/lib/confirm';
import { formatMoney } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { formatDate, timeAgo } from '@/lib/format';
import { keys, useBill, useBillAudit } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { radius, space, useTheme } from '@/theme';

export default function BillDetail() {
  const id = useTripId();
  const { billId } = useLocalSearchParams<{ billId: string }>();
  const t = useTheme();
  const qc = useQueryClient();
  const { trip, me, byId, nameOf, isOrganizer } = useTripData(id);
  const bill = useBill(billId);
  const history = useBillAudit(billId);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (bill.data?.receipt_path) receiptUrl(bill.data.receipt_path).then(setPhoto);
  }, [bill.data?.receipt_path]);

  if (bill.error && !bill.data) return <LoadError what="this bill" error={bill.error} onRetry={() => void bill.refetch()} />;
  if (bill.isLoading) return <Loading />;
  const b = bill.data;
  if (!b || !trip) {
    return (
      <Screen>
        <Text muted>This bill was deleted.</Text>
      </Screen>
    );
  }
  const base = trip.base_currency;
  const payers = b.bill_payers && b.bill_payers.length > 1 ? [...b.bill_payers].sort((x, y) => y.amount_minor - x.amount_minor) : null;
  const isPayer = (u: string) => (payers ? payers.some((p) => p.user_id === u) : u === b.paid_by);
  const payerNames = payers ? payers.map((p) => nameOf(p.user_id)).join(' and ') : nameOf(b.paid_by);
  const paidByText = payers ? payers.map((p) => `${nameOf(p.user_id)} ${formatMoney(p.amount_minor, b.currency)}`).join(', ') : nameOf(b.paid_by);
  const canEdit = b.created_by === me || isPayer(me) || isOrganizer;
  const foreign = b.currency !== base;
  const shareFor = (userId: string) => b.bill_shares.find((s) => s.user_id === userId);

  const remove = async () => {
    if (!(await confirm('Delete this bill?', 'Everyone’s balances will be updated.', 'Delete', true))) return;
    setBusy(true);
    try {
      await deleteBill(b.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.bills(id) }),
        qc.invalidateQueries({ queryKey: keys.shares(id) }),
      ]);
      router.back();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Row gap={space.md} align="flex-start">
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="heading">{b.title}</Text>
            <Text variant="caption" muted>
              {b.kitty_id ? `Paid from the kitty (${nameOf(b.paid_by)} had it)` : payers ? `Paid by ${paidByText}` : `${nameOf(b.paid_by)} paid`} · {formatDate(b.bill_date)}
              {b.source === 'ai' ? ' · read from receipt' : ''}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text variant="money">{formatMoney(b.total_minor, b.currency)}</Text>
            {foreign ? <Text variant="caption" muted>{formatMoney(b.total_base_minor, base)}</Text> : null}
          </View>
        </Row>
        {foreign ? (
          <Text variant="caption" faint testID="fx-lock">
            🔒 1 {b.currency} = {Number(b.fx_rate)} {base}
            {b.fx_source === 'ecb' ? ' · European Central Bank rate' : b.fx_source === 'manual' ? ' · rate entered by hand' : ''}
            {b.fx_locked_at ? ` · locked ${formatDate(b.fx_locked_at.slice(0, 10))}` : ''}. Shares stay in {base} at this rate.
          </Text>
        ) : null}
        {photo ? (
          <Pressable onPress={() => Linking.openURL(photo)}>
            <Image source={{ uri: photo }} style={{ width: '100%', height: 220, borderRadius: radius.md, backgroundColor: t.surfaceAlt }} contentFit="cover" />
          </Pressable>
        ) : null}
        {b.notes ? <Text muted>{b.notes}</Text> : null}
      </Card>

      <Stack gap={space.sm}>
        <SectionTitle>Shares</SectionTitle>
        <Card>
          {b.bill_shares
            .slice()
            .sort((x, y) => y.amount_minor - x.amount_minor)
            .map((s) => {
              const m = byId.get(s.user_id);
              return (
                <ListRow
                  key={s.user_id}
                  left={<Avatar id={s.user_id} name={m?.profile.display_name ?? '?'} url={m?.profile.avatar_url} size={32} />}
                  title={nameOf(s.user_id)}
                  subtitle={payers ? (isPayer(s.user_id) ? 'Paid part of the bill' : `Owes ${payerNames}`) : s.user_id === b.paid_by ? 'Paid the bill' : `Owes ${nameOf(b.paid_by)}`}
                  right={
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text variant="money">{formatMoney(foreign ? s.amount_base_minor : s.amount_minor, base)}</Text>
                      {foreign ? <Text variant="caption" muted>{formatMoney(s.amount_minor, b.currency)}</Text> : null}
                    </View>
                  }
                />
              );
            })}
        </Card>
      </Stack>

      {b.split_mode === 'itemized' && b.bill_items.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>Items</SectionTitle>
          <Card>
            {b.bill_items.map((it, i) => (
              <View key={it.id}>
                {i > 0 ? <Divider /> : null}
                <ListRow
                  title={it.name || `Item ${i + 1}`}
                  subtitle={it.bill_item_shares
                    .map((s) => `${nameOf(s.user_id)}${s.weight > 1 ? ` ×${s.weight}` : ''}`)
                    .join(', ')}
                  right={<Text variant="money">{formatMoney(it.line_total_minor, b.currency)}</Text>}
                />
              </View>
            ))}
            {[
              ['Tax', b.tax_minor],
              ['Service', b.service_minor],
              ['Tip', b.tip_minor],
              ['Discount', -b.discount_minor],
            ]
              .filter(([, v]) => v !== 0)
              .map(([label, v]) => (
                <Row key={label as string} style={{ justifyContent: 'space-between' }}>
                  <Text muted>{label}</Text>
                  <Text variant="money" color={(v as number) < 0 ? t.success : t.text}>
                    {(v as number) < 0 ? '−' : ''}
                    {formatMoney(Math.abs(v as number), b.currency)}
                  </Text>
                </Row>
              ))}
          </Card>
        </Stack>
      ) : (
        <Text variant="caption" muted testID="bill-split-mode">
          {b.split_mode === 'exact'
            ? `Split by exact amounts between ${b.bill_shares.length} people.`
            : b.split_mode === 'percent'
              ? `Split by percentage: ${b.bill_shares
                  .filter((s) => s.input != null)
                  .map((s) => `${nameOf(s.user_id)} ${(Number(s.input) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`)
                  .join(', ')}.`
              : b.split_mode === 'shares'
                ? `Split by shares: ${b.bill_shares
                    .filter((s) => s.input != null)
                    .map((s) => `${nameOf(s.user_id)} ×${s.input}`)
                    .join(', ')}.`
                : `Split equally between ${b.bill_shares.length} people.`}
        </Text>
      )}

      {shareFor(me) && !isPayer(me) ? (
        <Banner tone="info">
          Your share is {formatMoney(shareFor(me)!.amount_base_minor, base)}. Settle up with {payers ? 'whoever paid' : nameOf(b.paid_by)} from the Balances tab.
        </Banner>
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {canEdit ? (
        <Row>
          <Button
            title="Edit"
            icon="edit"
            kind="secondary"
            style={{ flex: 1 }}
            onPress={() => router.push({ pathname: '/trip/[id]/bill/new', params: { id, billId: b.id } })}
          />
          <Button title="Delete" icon="trash" kind="danger" style={{ flex: 1 }} onPress={remove} loading={busy} />
        </Row>
      ) : null}

      {history.data && history.data.length > 0 ? (
        <Stack gap={space.sm}>
          <SectionTitle>History</SectionTitle>
          <Card testID="bill-history">
            {history.data.map((e, i) => {
              const text = describeAudit(e, nameOf, me, base);
              return (
                <View key={e.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListRow
                    title={text.title}
                    subtitle={
                      <Text variant="caption" muted>
                        {[text.detail, timeAgo(e.at)].filter(Boolean).join('\n')}
                      </Text>
                    }
                  />
                </View>
              );
            })}
          </Card>
        </Stack>
      ) : null}
    </Screen>
  );
}
