/**
 * "Add to calendar": your trips (or one trip) in Google Calendar, Apple
 * Calendar or Outlook, kept up to date. The link is private: anyone who has it
 * sees the plans and bookings of your trips, so it can be replaced.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Linking } from 'react-native';

import { myCalendarLink, resetCalendarLink } from '@/lib/api';
import { calendarUrl, googleCalendarUrl, webcalUrl } from '@/lib/calendar';
import { confirm } from '@/lib/confirm';
import { errorMessage } from '@/lib/errors';
import { space } from '@/theme';
import { Banner, Button, Card, Row, Stack, Text } from './ui';

const KEY = ['calendar-link'] as const;

function useCalendarLink(enabled: boolean) {
  return useQuery({ queryKey: KEY, queryFn: myCalendarLink, enabled, staleTime: Infinity, gcTime: 30 * 60_000 });
}

/** The subscribe buttons for a link (all trips, or one with tripId). */
function SubscribeButtons({ token, tripId }: { token: string; tripId?: string }) {
  const url = calendarUrl(token, tripId);
  const [copied, setCopied] = useState(false);
  return (
    <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
      <Button title="Google Calendar" small kind="secondary" onPress={() => Linking.openURL(googleCalendarUrl(url))} testID="calendar-google" />
      <Button title="Apple Calendar or Outlook" small kind="secondary" onPress={() => Linking.openURL(webcalUrl(url))} testID="calendar-webcal" />
      <Button
        title={copied ? 'Copied' : 'Copy link'}
        small
        kind="ghost"
        onPress={async () => {
          await Clipboard.setStringAsync(url);
          setCopied(true);
        }}
        testID="calendar-copy"
      />
    </Row>
  );
}

/** Profile: all your trips in your calendar. */
export function CalendarCard() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const link = useCalendarLink(open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = async () => {
    const ok = await confirm('Replace your calendar link?', 'Calendars subscribed to the old link stop updating. Add the new one to keep your trips there.', 'Replace', true);
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      qc.setQueryData(KEY, await resetCalendarLink());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card testID="calendar-card">
      <Text variant="heading">Add your trips to your calendar</Text>
      <Text variant="caption" muted>
        Trip dates, plan stops and bookings show up in Google Calendar, Apple Calendar or Outlook, and stay up to date.
      </Text>
      {!open ? (
        <Button title="Get my calendar link" small kind="secondary" onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start' }} testID="calendar-open" />
      ) : link.data ? (
        <Stack gap={space.sm}>
          <SubscribeButtons token={link.data} />
          <Text variant="caption" muted testID="calendar-url">
            {calendarUrl(link.data)}
          </Text>
          <Text variant="caption" muted>
            Keep this link to yourself: anyone who has it can see your trips’ plans and bookings.
          </Text>
          <Button title="Replace the link" small kind="ghost" loading={busy} onPress={reset} style={{ alignSelf: 'flex-start' }} testID="calendar-reset" />
        </Stack>
      ) : link.error ? (
        <Banner tone="danger">{errorMessage(link.error)}</Banner>
      ) : (
        <Text variant="caption" muted>Getting your link…</Text>
      )}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}

/** Trip plan: just this trip in your calendar. */
export function TripCalendarButton({ tripId }: { tripId: string }) {
  const [open, setOpen] = useState(false);
  const link = useCalendarLink(open);
  if (!open) {
    return <Button title="Add this trip to my calendar" icon="calendar" kind="ghost" small onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start' }} testID="trip-calendar" />;
  }
  return (
    <Card testID="trip-calendar-card">
      <Text variant="label">Add this trip to your calendar</Text>
      {link.data ? <SubscribeButtons token={link.data} tripId={tripId} /> : link.error ? <Banner tone="danger">{errorMessage(link.error)}</Banner> : <Text variant="caption" muted>Getting your link…</Text>}
    </Card>
  );
}
