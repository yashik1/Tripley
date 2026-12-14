/**
 * The trip budget on the bills tab: spent against the group's budget, per
 * person, and what the money went on (by category). The organizer sets or
 * clears the budget here; everyone sees it.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { updateTrip } from '@/lib/api';
import { budgetSummary, CATEGORY_INFO } from '@/lib/budget';
import { formatMoney, minorToInput, parseAmount } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { keys } from '@/lib/queries';
import type { Trip } from '@/lib/types';
import { space, useTheme } from '@/theme';
import { ProgressBar } from './Travel';
import { Banner, Button, Card, Field, Row, Stack, Text } from './ui';

type BillLike = { total_base_minor: number; category?: string | null };

export function BudgetCard({ trip, bills, members, isOrganizer }: { trip: Trip; bills: BillLike[]; members: number; isOrganizer: boolean }) {
  const t = useTheme();
  const qc = useQueryClient();
  const base = trip.base_currency;
  const s = budgetSummary(bills, trip.budget_minor ?? null, members);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(trip.budget_minor ? minorToInput(trip.budget_minor, base) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (value: number | null) => {
    setError(null);
    setBusy(true);
    try {
      await updateTrip(trip.id, { budget_minor: value });
      await Promise.all([qc.invalidateQueries({ queryKey: keys.trip(trip.id) }), qc.invalidateQueries({ queryKey: keys.trips })]);
      setEditing(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = () => {
    const minor = parseAmount(text, base);
    if (minor === null || minor <= 0) return setError(`Enter the budget in ${base}, like 2000.`);
    void save(minor);
  };

  // Nothing to show: no budget, no bills, and not the organizer.
  if (s.budget === null && !s.byCategory.length && !isOrganizer) return null;

  return (
    <Card testID="budget-card">
      <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
        <Text variant="heading">Budget</Text>
        {isOrganizer && !editing ? (
          <Button title={s.budget === null ? 'Set a budget' : 'Change'} kind="ghost" small onPress={() => setEditing(true)} testID="budget-edit" />
        ) : null}
      </Row>

      {editing ? (
        <Stack gap={space.sm}>
          <Field
            label={`The group's budget for the whole trip (${base})`}
            value={text}
            onChangeText={setText}
            keyboardType="decimal-pad"
            placeholder="2000"
            onSubmitEditing={submit}
            testID="budget-input"
          />
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            <Button title="Save" small onPress={submit} loading={busy} testID="budget-save" />
            {s.budget !== null ? <Button title="Remove the budget" kind="ghost" small onPress={() => save(null)} /> : null}
            <Button title="Cancel" kind="ghost" small onPress={() => setEditing(false)} />
          </Row>
        </Stack>
      ) : s.budget !== null ? (
        <Stack gap={space.xs}>
          <Text testID="budget-progress">
            <Text variant="money">{formatMoney(s.spent, base)}</Text>
            <Text muted>{` of ${formatMoney(s.budget, base)} · ${s.percent}%`}</Text>
          </Text>
          <ProgressBar value={Math.min(100, s.percent ?? 0)} color={s.over ? t.danger : (s.percent ?? 0) >= 80 ? t.warning : undefined} label={`${s.percent}% of the budget spent`} />
          <Text variant="caption" muted testID="budget-per-person">
            {`${formatMoney(s.budgetPerPerson ?? 0, base)} each across ${Math.max(1, members)} ${members === 1 ? 'person' : 'people'} · ${formatMoney(s.spentPerPerson, base)} each spent so far`}
          </Text>
          {s.over ? (
            <Banner tone="danger" title="Over budget">{`${formatMoney(-(s.left ?? 0), base)} more than planned.`}</Banner>
          ) : (
            <Text variant="caption" muted>{`${formatMoney(s.left ?? 0, base)} left`}</Text>
          )}
        </Stack>
      ) : isOrganizer ? (
        <Text variant="caption" muted>Set a budget and see how the group’s doing as the bills roll in. No judgement.</Text>
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}

      {s.byCategory.length ? (
        <Stack gap={space.xs} style={{ marginTop: space.xs }}>
          <Text variant="label" muted>What it went on</Text>
          {s.byCategory.map((c) => (
            <View key={c.category} style={{ gap: 4 }} testID={`budget-category-${c.category}`}>
              <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
                <Text>{`${CATEGORY_INFO[c.category].emoji} ${CATEGORY_INFO[c.category].label}`}</Text>
                <Text variant="caption" muted>{`${formatMoney(c.spent, base)} · ${c.percentOfSpent}%`}</Text>
              </Row>
              <ProgressBar value={c.percentOfSpent} height={6} label={`${CATEGORY_INFO[c.category].label}: ${c.percentOfSpent}% of spending`} />
            </View>
          ))}
        </Stack>
      ) : null}
    </Card>
  );
}
