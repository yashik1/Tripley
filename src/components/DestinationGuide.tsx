/**
 * "Things to do in <place>": see, do, eat, drink and shop, from Wikivoyage,
 * with one tap to add a place to the bucket list. Asked for only when opened
 * (only the destination's name goes to Wikivoyage), shown with its credit.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { addSuggestion } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { fetchGuide, GUIDE_TYPE_INFO, GUIDE_TYPES, guideIdea, guideTitle, type GuideItem, type GuideType } from '@/lib/guide';
import { keys } from '@/lib/queries';
import { space, useTheme } from '@/theme';
import { Banner, Button, Card, Row, Segmented, Stack, Text } from './ui';

const PAGE = 8;

function Place({ item, added, onAdd, canAdd }: { item: GuideItem; added: boolean; onAdd: () => Promise<void>; canAdd: boolean }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = [item.hours, item.price].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: 4, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: t.border }} testID={`guide-item-${item.name}`}>
      <Text style={{ fontWeight: '600' }}>{item.alt ? `${item.name} (${item.alt})` : item.name}</Text>
      {item.description ? (
        <Text variant="caption" muted numberOfLines={3}>
          {item.description}
        </Text>
      ) : null}
      {meta ? (
        <Text variant="caption" faint numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {added ? (
          <Text variant="caption" color={t.primary} testID={`guide-added-${item.name}`}>
            ✓ On the bucket list
          </Text>
        ) : canAdd ? (
          <Button
            title="+ Add to ideas"
            small
            kind="secondary"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              setError(null);
              try {
                await onAdd();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
            testID={`guide-add-${item.name}`}
          />
        ) : null}
        {item.url ? <Button title="Website" small kind="ghost" onPress={() => Linking.openURL(item.url!)} /> : null}
      </Row>
      {error ? <Text variant="caption" color={t.danger}>{error}</Text> : null}
    </View>
  );
}

export function DestinationGuide({ tripId, destination, existingNames, active }: { tripId: string; destination: string; existingNames: string[]; active: boolean }) {
  const t = useTheme();
  const qc = useQueryClient();
  const place = guideTitle(destination);
  const [open, setOpen] = useState(false);
  const guide = useQuery({
    queryKey: ['guide', place],
    queryFn: ({ signal }) => fetchGuide(destination, fetch, signal),
    enabled: open && !!place,
    staleTime: 7 * 24 * 60 * 60_000,
    gcTime: 7 * 24 * 60 * 60_000,
    retry: 1,
  });
  const items = guide.data?.items ?? [];
  const types = GUIDE_TYPES.filter((ty) => items.some((i) => i.type === ty));
  const [type, setType] = useState<GuideType>('see');
  const current = types.includes(type) ? type : types[0];
  const [shown, setShown] = useState(PAGE);
  const list = items.filter((i) => i.type === current);
  const names = new Set(existingNames.map((n) => n.trim().toLowerCase()));

  if (!place) return null;
  if (!open) {
    return (
      <Card testID="guide-card">
        <Row gap={space.sm} style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="heading">{`Things to do in ${place}`}</Text>
            <Text variant="caption" muted>Sights, food and drink from the free travel guide Wikivoyage.</Text>
          </View>
          <Button title="Show" small kind="secondary" onPress={() => setOpen(true)} testID="guide-open" />
        </Row>
      </Card>
    );
  }

  return (
    <Card testID="guide-card">
      <Text variant="heading">{`Things to do in ${guide.data?.title ?? place}`}</Text>
      {guide.isLoading ? (
        <Text variant="caption" muted>Looking it up…</Text>
      ) : guide.error ? (
        <Banner tone="warning" action={<Button title="Try again" small kind="secondary" onPress={() => void guide.refetch()} testID="guide-retry" />}>
          The guide isn’t available right now.
        </Banner>
      ) : !guide.data ? (
        <Text variant="caption" muted testID="guide-none">{`Wikivoyage has no guide for ${place}.`}</Text>
      ) : (
        <Stack gap={space.sm}>
          {types.length > 1 ? (
            <Segmented
              options={types.map((ty) => ({ value: ty, label: GUIDE_TYPE_INFO[ty].label }))}
              value={current}
              onChange={(v) => {
                setType(v);
                setShown(PAGE);
              }}
            />
          ) : null}
          <View>
            {list.slice(0, shown).map((item) => (
              <Place
                key={item.id}
                item={item}
                added={names.has(item.name.trim().toLowerCase())}
                canAdd={active}
                onAdd={async () => {
                  await addSuggestion(tripId, { ...guideIdea(item), photo_path: null, cost_minor: null, cost_currency: null, preferred_day: null });
                  await qc.invalidateQueries({ queryKey: keys.suggestions(tripId) });
                }}
              />
            ))}
          </View>
          {list.length > shown ? (
            <Button title={`Show more (${list.length - shown})`} small kind="ghost" onPress={() => setShown(shown + PAGE)} style={{ alignSelf: 'flex-start' }} />
          ) : null}
          <Text
            variant="caption"
            faint
            accessibilityRole="link"
            onPress={() => Linking.openURL(guide.data!.url)}
            style={{ color: t.textFaint, textDecorationLine: 'underline' }}
            testID="guide-credit">
            From Wikivoyage · CC BY-SA 4.0
          </Text>
        </Stack>
      )}
    </Card>
  );
}
