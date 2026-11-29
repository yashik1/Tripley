/**
 * "Check status" on a flight booking from two days before it departs, when
 * live flight status is set up on the server. Shows the source and when it
 * was checked; nothing at all when it isn't set up.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { checkFlightStatus, flightStatusConfigured } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { FLIGHT_STATUS_ON } from '@/lib/features';
import type { FlightEnd, FlightStatus } from '@/lib/types';
import { radius, space, useTheme } from '@/theme';

const hhmm = (s: string | null) => (s ? (/(\d{2}:\d{2})/.exec(s)?.[1] ?? s) : null);

function endLine(label: string, e: FlightEnd) {
  const time = hhmm(e.expected) && hhmm(e.expected) !== hhmm(e.scheduled) ? `${hhmm(e.scheduled)} → ${hhmm(e.expected)}` : hhmm(e.scheduled);
  return [label, e.airport, time, e.terminal ? `Terminal ${e.terminal}` : null, e.gate ? `Gate ${e.gate}` : null].filter(Boolean).join(' · ');
}

export function FlightStatusRow({ bookingId, title }: { bookingId: string; title: string }) {
  const t = useTheme();
  // Archived (src/lib/features.ts): without the build switch the server isn't even asked.
  const configured = useQuery({ queryKey: ['flightStatusConfigured'], queryFn: flightStatusConfigured, staleTime: 60 * 60_000, enabled: FLIGHT_STATUS_ON });
  const [result, setResult] = useState<{ flight: FlightStatus | null; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!FLIGHT_STATUS_ON || !configured.data) return null;
  const f = result?.flight;
  const bad = f && /cancel|divert/i.test(f.status);
  const late = f && (/delay/i.test(f.status) || (hhmm(f.departure.expected) && hhmm(f.departure.expected) !== hhmm(f.departure.scheduled)));
  return (
    <View style={{ gap: space.xs }}>
      <Button
        title={f ? 'Check again' : 'Check flight status'}
        icon="refresh"
        kind="ghost"
        small
        loading={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            setResult(await checkFlightStatus(bookingId));
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
        testID={`flight-check-${title}`}
        style={{ alignSelf: 'flex-start' }}
      />
      {f ? (
        <View style={{ backgroundColor: bad ? t.dangerSoft : late ? t.warningSoft : t.successSoft, borderRadius: radius.sm, padding: space.sm, gap: 2 }} testID={`flight-status-${title}`}>
          <Text variant="label" color={bad ? t.danger : late ? t.warning : t.success}>
            {f.flight}: {f.status}
          </Text>
          <Text variant="caption">{endLine('Departs', f.departure)}</Text>
          <Text variant="caption">{endLine('Arrives', f.arrival)}</Text>
          <Text variant="caption" faint>
            {f.source}, checked {new Date(f.fetched_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. Always check with the airline.
          </Text>
        </View>
      ) : result?.reason ? (
        <Text variant="caption" muted>{result.reason}</Text>
      ) : null}
      {error ? <Text variant="caption" color={t.danger}>{error}</Text> : null}
    </View>
  );
}
