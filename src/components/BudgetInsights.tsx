/**
 * "Spending" on the bills tab (src/lib/budget-insights.ts): what the group can
 * still spend each day, where the spending is heading, a bar for each day of
 * the trip against the daily budget, your share against the budget, and what
 * the stops still to come cost. Says nothing it can't work out.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { BudgetInsights as Insights, DaySpend } from '@/lib/budget-insights';
import { defaultDay } from '@/lib/budget-insights';
import { formatMoney } from '@/lib/currency';
import { space, useTheme } from '@/theme';
import { Banner, Card, Row, Stack, Text } from './ui';

const CHART_HEIGHT = 96;

const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const dayNumber = (iso: string) => String(Number(iso.slice(8, 10)));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Whether the card has anything to say. */
export function hasInsights(x: Insights): boolean {
  return !!(x.allowance || x.pace || x.averagePerDay || x.planned || x.days.some((d) => d.spent > 0) || (x.mine.budgetEach !== null && x.mine.share > 0));
}

export function BudgetInsights({ insights: x, base, today }: { insights: Insights; base: string; today: string }) {
  const money = (m: number) => formatMoney(m, base);
  if (!hasInsights(x)) return null;

  return (
    <Card testID="budget-insights">
      <Text variant="heading">Spending</Text>

      {x.allowance ? (
        <View testID="insight-allowance" accessible accessibilityLabel={`${money(x.allowance.perDay)} a day left for ${plural(x.allowance.days, 'day', 'days')}, ${money(x.allowance.perPerson)} each`}>
          <Text>
            <Text variant="money">{money(x.allowance.perDay)}</Text>
            <Text muted>{' a day'}</Text>
          </Text>
          <Text variant="caption" muted>
            {`${x.phase === 'before' ? `for the ${plural(x.allowance.days, 'day', 'days')} of the trip` : `left for the ${plural(x.allowance.days, 'day', 'days')} to go, today included`} · ${money(x.allowance.perPerson)} each`}
          </Text>
        </View>
      ) : x.averagePerDay !== null ? (
        <View testID="insight-average">
          <Text>
            <Text variant="money">{money(x.averagePerDay)}</Text>
            <Text muted>{' a day'}</Text>
          </Text>
          <Text variant="caption" muted>{`on average over the ${plural(x.tripDays ?? 0, 'day', 'days')}`}</Text>
        </View>
      ) : null}

      {x.pace ? <Pace pace={x.pace} money={money} /> : null}

      {x.days.some((d) => d.spent > 0) ? <DayChart insights={x} today={today} money={money} /> : null}

      {x.mine.budgetEach !== null && x.mine.share > 0 ? (
        <Text variant="caption" muted testID="insight-mine">
          {`Your share: ${money(x.mine.share)} of ${money(x.mine.budgetEach)} each · `}
          {(x.mine.leftForYou ?? 0) >= 0 ? `${money(x.mine.leftForYou ?? 0)} left for you` : `${money(-(x.mine.leftForYou ?? 0))} over your part`}
        </Text>
      ) : null}

      {x.planned ? (
        <Text variant="caption" muted testID="insight-planned">
          {x.planned.stops > 0 ? `Stops still to come: about ${money(x.planned.perPerson)} each (${plural(x.planned.stops, 'stop', 'stops')})` : 'Stops still to come'}
          {x.planned.unconverted > 0
            ? `${x.planned.stops > 0 ? ', plus' : ':'} ${plural(x.planned.unconverted, 'stop', 'stops')} priced in a currency nobody has paid in yet`
            : ''}
          {x.planned.stops > 0 && x.mine.leftForYou !== null && x.mine.leftForYou > 0
            ? x.planned.perPerson <= x.mine.leftForYou
              ? ' · fits in what’s left for you'
              : ' · more than what’s left for you'
            : ''}
        </Text>
      ) : null}
    </Card>
  );
}

function Pace({ pace, money }: { pace: NonNullable<Insights['pace']>; money: (m: number) => string }) {
  const lead = `At this pace (${money(pace.perDay)} a day over the first ${plural(pace.daysCounted, 'day', 'days')}), the trip comes to about ${money(pace.forecast)}`;
  if (pace.vsBudget !== null && pace.vsBudget < 0) {
    return (
      <View testID="insight-pace">
        <Banner tone="warning" title="Heading over budget">{`${lead}: ${money(-pace.vsBudget)} over.`}</Banner>
      </View>
    );
  }
  return (
    <Text variant="caption" muted testID="insight-pace">
      {pace.vsBudget === null ? `${lead}.` : pace.vsBudget === 0 ? `${lead}, right on the budget.` : `${lead}, ${money(pace.vsBudget)} under the budget.`}
    </Text>
  );
}

function DayChart({ insights: x, today, money }: { insights: Insights; today: string; money: (m: number) => string }) {
  const t = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const [asList, setAsList] = useState(false);
  const selected = chosen ?? defaultDay(x, today);
  const max = Math.max(1, x.dailyBudget ?? 0, ...x.days.map((d) => d.spent));
  const every = Math.max(1, Math.ceil(x.days.length / 8)); // at most about 8 day numbers under the bars
  const describe = (d: DaySpend) => {
    const vs = x.dailyBudget === null || d.spent === 0 ? '' : d.spent > x.dailyBudget ? ` · ${money(d.spent - x.dailyBudget)} over the day’s budget` : ` · ${money(x.dailyBudget - d.spent)} under the day’s budget`;
    return `${dayLabel(d.day)}${d.day === today ? ' (today)' : ''} · ${d.spent ? `${money(d.spent)} · ${plural(d.bills, 'bill', 'bills')}` : 'nothing spent'}${vs}`;
  };
  const current = x.days.find((d) => d.day === selected);

  return (
    <Stack gap={space.xs} testID="insight-chart">
      <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
        <Text variant="label" muted>Spent each day</Text>
        <Pressable onPress={() => setAsList((v) => !v)} accessibilityRole="button" hitSlop={8} testID="insight-list-toggle">
          <Text variant="caption" color={t.primary} style={{ fontWeight: '600' }}>{asList ? 'Show chart' : 'Show as list'}</Text>
        </Pressable>
      </Row>

      {asList ? (
        <Stack gap={2} testID="insight-list">
          {x.days.map((d) => (
            <Row key={d.day} gap={space.sm} style={{ justifyContent: 'space-between' }}>
              <Text variant="caption">{dayLabel(d.day)}</Text>
              <Text variant="caption" muted>{d.spent ? `${money(d.spent)} · ${plural(d.bills, 'bill', 'bills')}` : '—'}</Text>
            </Row>
          ))}
        </Stack>
      ) : (
        <>
          <Text variant="caption" testID="insight-readout" numberOfLines={2}>
            {current ? describe(current) : ' '}
          </Text>
          <View style={{ height: CHART_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderColor: t.border }}>
            {x.days.map((d) => {
              const on = d.day === selected;
              const h = d.spent > 0 ? Math.max(3, Math.round((d.spent / max) * CHART_HEIGHT)) : 2;
              return (
                <Pressable
                  key={d.day}
                  testID={`insight-day-${d.day}`}
                  accessibilityRole="button"
                  accessibilityLabel={describe(d)}
                  accessibilityState={{ selected: on }}
                  onPress={() => setChosen(d.day)}
                  onHoverIn={() => setChosen(d.day)}
                  style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                  <View
                    style={{
                      height: h,
                      borderTopLeftRadius: d.spent > 0 ? 4 : 0,
                      borderTopRightRadius: d.spent > 0 ? 4 : 0,
                      backgroundColor: d.spent > 0 ? t.primary : t.border,
                      opacity: selected && !on && d.spent > 0 ? 0.5 : 1,
                    }}
                  />
                </Pressable>
              );
            })}
            {x.dailyBudget !== null ? (
              <View
                pointerEvents="none"
                style={{ position: 'absolute', left: 0, right: 0, bottom: Math.round((x.dailyBudget / max) * CHART_HEIGHT), height: 0, borderTopWidth: 1.5, borderColor: t.textMuted }}
              />
            ) : null}
          </View>
          <Row gap={2}>
            {x.days.map((d, i) => (
              <Text
                key={d.day}
                variant="caption"
                faint={d.day !== selected}
                style={{ flex: 1, textAlign: 'center', fontSize: 11, fontWeight: d.day === selected ? '700' : '400' }}
                numberOfLines={1}>
                {i % every === 0 || d.day === selected ? dayNumber(d.day) : ''}
              </Text>
            ))}
          </Row>
          {x.dailyBudget !== null || x.beforeTrip > 0 ? (
            <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
              {x.dailyBudget !== null ? (
                <View testID="insight-daily-budget" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 14, height: 0, borderTopWidth: 1.5, borderColor: t.textMuted }} />
                  <Text variant="caption" muted>{`Daily budget ${money(x.dailyBudget)}`}</Text>
                </View>
              ) : null}
              {x.beforeTrip > 0 ? <Text variant="caption" muted>{`Plus ${money(x.beforeTrip)} paid before the trip`}</Text> : null}
            </Row>
          ) : null}
        </>
      )}
    </Stack>
  );
}
