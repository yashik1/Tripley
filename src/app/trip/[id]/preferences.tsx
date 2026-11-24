/**
 * What you want from this trip. Only you see your answers; the group sees
 * them added up without names (People tab), and so does the AI plan draft.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { Banner, Button, Card, Chip, Field, LoadError, Loading, Row, Screen, Segmented, Stack, Text } from '@/components/ui';
import { saveMyPrefs } from '@/lib/api';
import { minorToInput, parseAmount } from '@/lib/currency';
import { errorMessage } from '@/lib/errors';
import { INTERESTS, PACES, type Pace } from '@/lib/prefs';
import { keys, useMyPrefs } from '@/lib/queries';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import type { MemberPrefs } from '@/lib/types';
import { space } from '@/theme';

export default function Preferences() {
  const id = useTripId();
  const { trip } = useTripData(id);
  const mine = useMyPrefs(id);
  if (mine.error && mine.data === undefined) return <LoadError what="your preferences" error={mine.error} onRetry={() => void mine.refetch()} />;
  if (mine.isLoading || !trip) return <Loading />;
  return <Form key={mine.data?.updated_at ?? 'new'} tripId={id} currency={trip.base_currency} initial={mine.data ?? null} />;
}

function Form({ tripId, currency, initial }: { tripId: string; currency: string; initial: MemberPrefs | null }) {
  const qc = useQueryClient();
  const [budget, setBudget] = useState(initial?.budget_minor != null ? minorToInput(initial.budget_minor, currency) : '');
  const [interests, setInterests] = useState<string[]>(initial?.interests ?? []);
  const [pace, setPace] = useState<Pace | 'none'>(initial?.pace ?? 'none');
  const [diet, setDiet] = useState(initial?.diet ?? '');
  const [access, setAccess] = useState(initial?.access_needs ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const budgetMinor = budget.trim() ? parseAmount(budget, currency) : null;
  const budgetError = budget.trim() && (budgetMinor === null || budgetMinor < 0) ? 'Enter an amount, like 800.' : null;

  const save = async () => {
    if (budgetError) return setError(budgetError);
    setBusy(true);
    setError(null);
    try {
      await saveMyPrefs(tripId, {
        budget_minor: budgetMinor ?? null,
        interests,
        pace: pace === 'none' ? null : pace,
        diet: diet.trim() || null,
        access_needs: access.trim() || null,
      });
      await Promise.all([qc.invalidateQueries({ queryKey: keys.myPrefs(tripId) }), qc.invalidateQueries({ queryKey: keys.prefsSummary(tripId) })]);
      if (router.canGoBack()) router.back();
      else router.replace({ pathname: '/trip/[id]/people', params: { id: tripId } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Save" icon="check" onPress={save} loading={busy} testID="prefs-save" />}>
      <Banner tone="info" icon="people" title="Only you see your answers">
        The group sees everyone’s answers added up, without names. Budgets show as a range once three people have given one.
      </Banner>

      <Field
        label={`Your budget for the trip (${currency}, optional)`}
        testID="prefs-budget"
        value={budget}
        onChangeText={setBudget}
        placeholder="800"
        keyboardType="decimal-pad"
        hint="Everything you’d spend, for you: stay, travel, food and fun."
        error={budgetError}
      />

      <Stack gap={space.sm}>
        <Text variant="label" muted>What you’d love to do</Text>
        <Row style={{ flexWrap: 'wrap' }} gap={space.xs}>
          {INTERESTS.map((i) => (
            <Chip
              key={i.value}
              label={`${i.emoji} ${i.label}`}
              selected={interests.includes(i.value)}
              onPress={() => setInterests(interests.includes(i.value) ? interests.filter((x) => x !== i.value) : [...interests, i.value])}
              testID={`prefs-interest-${i.value}`}
            />
          ))}
        </Row>
      </Stack>

      <Stack gap={space.sm}>
        <Text variant="label" muted>Pace</Text>
        <Segmented<Pace | 'none'>
          value={pace}
          onChange={setPace}
          options={[...PACES.map((p) => ({ value: p.value as Pace | 'none', label: p.label })), { value: 'none', label: 'No preference' }]}
        />
        {pace !== 'none' ? <Text variant="caption" faint>{PACES.find((p) => p.value === pace)?.detail}</Text> : null}
      </Stack>

      <Card>
        <Field label="Food needs (optional)" testID="prefs-diet" value={diet} onChangeText={setDiet} placeholder="Vegetarian, no nuts…" maxLength={120} />
        <Field
          label="Access needs (optional)"
          testID="prefs-access"
          value={access}
          onChangeText={setAccess}
          placeholder="Step-free routes, no long walks…"
          maxLength={300}
          multiline
        />
        <Text variant="caption" faint>Shared with the group without your name, so plans can work for everyone.</Text>
      </Card>
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Screen>
  );
}
