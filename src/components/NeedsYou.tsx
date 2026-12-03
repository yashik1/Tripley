/**
 * "Needs you" on the trip overview: what the trip is waiting on from you
 * (src/lib/attention.ts), each opening the screen where it's done. Urgent
 * ones first, in the warning colour; the first four show, the rest behind
 * "Show all".
 */
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { Card, Row, Text } from '@/components/ui';
import type { AttentionItem, AttentionKind } from '@/lib/attention';
import { radius, space, useTheme } from '@/theme';

const ICON: Record<AttentionKind, IconName> = {
  confirm_payment: 'wallet',
  payment_disputed: 'wallet',
  cancel_by: 'clock',
  vote: 'poll',
  rsvp: 'calendar',
  dates: 'calendar',
  review_booking: 'mail',
  my_tasks: 'checklist',
  pick_bed: 'bed',
  settle_up: 'wallet',
};

const SHOWN = 4;

export function NeedsYou({ items }: { items: AttentionItem[] }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <Card testID="needs-you" style={{ gap: space.xs }}>
      <Row gap={space.sm}>
        <Text variant="heading" style={{ flex: 1 }}>Needs you</Text>
        <View
          accessible
          accessibilityLabel={`${items.length} ${items.length === 1 ? 'thing' : 'things'}`}
          style={{ minWidth: 26, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: t.primary, alignItems: 'center' }}>
          <Text variant="caption" color={t.primaryText} style={{ fontWeight: '700' }}>{items.length}</Text>
        </View>
      </Row>
      {shown.map((item) => {
        const tone = item.urgent ? t.coralText : t.primary;
        const soft = item.urgent ? t.coralSoft : t.primarySoft;
        return (
          <Pressable
            key={item.kind}
            testID={`needs-${item.kind}`}
            accessibilityRole="button"
            accessibilityLabel={[item.urgent ? 'Soon' : null, item.title, item.detail].filter(Boolean).join('. ')}
            onPress={() => router.push(item.href as Href)}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, borderRadius: radius.md })}>
            <Row gap={space.md} style={{ paddingVertical: space.sm }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: soft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={ICON[item.kind]} size={18} color={tone} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label" numberOfLines={2}>{item.title}</Text>
                {item.detail ? <Text variant="caption" muted numberOfLines={2}>{item.detail}</Text> : null}
              </View>
              {item.urgent ? (
                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: soft }}>
                  <Text variant="caption" color={tone} style={{ fontWeight: '700' }}>Soon</Text>
                </View>
              ) : null}
              <Icon name="chevron" size={16} color={t.textFaint} />
            </Row>
          </Pressable>
        );
      })}
      {items.length > SHOWN ? (
        <Pressable onPress={() => setAll((v) => !v)} accessibilityRole="button" testID="needs-you-more" hitSlop={6}>
          <Text variant="label" color={t.primary}>{all ? 'Show fewer' : `Show all ${items.length}`}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}
