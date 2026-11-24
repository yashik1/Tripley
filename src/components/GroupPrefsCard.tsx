/** What the group wants from the trip, added up without names, and a way to add yours. */
import { router } from 'expo-router';
import { View } from 'react-native';

import { Button, Card, QueryError, Row, Text } from '@/components/ui';
import { summaryLines, waitingFor } from '@/lib/prefs';
import { useMyPrefs, usePrefsSummary } from '@/lib/queries';
import { space } from '@/theme';

export function GroupPrefsCard({ tripId, currency, nameOf }: { tripId: string; currency: string; nameOf: (id: string) => string }) {
  const summary = usePrefsSummary(tripId);
  const mine = useMyPrefs(tripId);
  const s = summary.data;
  const lines = s ? summaryLines(s, currency) : [];
  // "Waiting for: you, Ben": you, in the middle of a sentence.
  const waiting = s ? waitingFor(s.waiting, (u) => (nameOf(u) === 'You' ? 'you' : nameOf(u))) : null;
  return (
    <Card testID="group-prefs">
      <Text variant="heading">What the group wants</Text>
      <QueryError what="the group’s preferences" query={summary} />
      {s ? (
        <Text variant="caption" muted testID="group-prefs-count">
          {s.answered === 0 ? 'Nobody has said yet.' : `${s.answered} of ${s.members} ${s.members === 1 ? 'person has' : 'people have'} said.`}
          {waiting ? ` ${waiting}.` : ''}
        </Text>
      ) : null}
      {lines.map((l) => (
        <View key={l.label} style={{ gap: 2 }}>
          <Text variant="label">{l.label}</Text>
          <Text muted>{l.text}</Text>
        </View>
      ))}
      <Row gap={space.sm}>
        <Button
          title={mine.data ? 'Change yours' : 'Add yours'}
          icon="edit"
          kind={mine.data ? 'secondary' : 'primary'}
          small
          onPress={() => router.push({ pathname: '/trip/[id]/preferences', params: { id: tripId } })}
          testID="group-prefs-edit"
        />
      </Row>
      <Text variant="caption" faint>Only you see your own answers. The AI plan draft uses these totals, never names.</Text>
    </Card>
  );
}
