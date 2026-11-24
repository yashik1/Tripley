/**
 * "Forward booking emails": your private address for this trip. A
 * confirmation forwarded there is read by Tripley's AI and added as a booking
 * only you see, until you share it. Hidden unless the build has an inbound
 * address (EXPO_PUBLIC_INBOUND_ADDRESS).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';

import { config } from '@/config';
import { myTripInbox, resetTripInbox } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { errorMessage } from '@/lib/errors';
import { inboxAddress, inboxConfigured } from '@/lib/inbox';
import { space } from '@/theme';
import { Banner, Button, Card, Row, Text } from './ui';

export function ForwardEmailsCard({ tripId }: { tripId: string }) {
  const qc = useQueryClient();
  const key = ['trip-inbox', tripId];
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inbox = useQuery({ queryKey: key, queryFn: () => myTripInbox(tripId), enabled: open, staleTime: Infinity, gcTime: 30 * 60_000 });
  if (!inboxConfigured(config.inboundAddress)) return null;
  const address = inbox.data ? inboxAddress(config.inboundAddress, inbox.data) : null;

  const reset = async () => {
    const ok = await confirm('Get a new address?', 'Emails sent to the old address won’t be added any more.', 'New address', true);
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      qc.setQueryData(key, await resetTripInbox(tripId));
      setCopied(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card testID="inbox-card">
      <Text variant="label">Forward booking emails</Text>
      <Text variant="caption" muted>
        Forward a confirmation (flight, train, hotel, tickets) to your own address for this trip, and Tripley adds the booking for you to check. It stays private until you share it.
      </Text>
      {!open ? (
        <Button title="Show my address" small kind="secondary" icon="mail" onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start' }} testID="inbox-open" />
      ) : inbox.isLoading ? (
        <Text variant="caption" muted>Getting your address…</Text>
      ) : inbox.error || !address ? (
        <Banner tone="warning" action={<Button title="Try again" small kind="secondary" onPress={() => void inbox.refetch()} />}>
          Your address isn’t available right now.
        </Banner>
      ) : (
        <>
          <Text style={{ fontWeight: '600' }} testID="inbox-address">
            {address}
          </Text>
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            <Button
              title={copied ? 'Copied' : 'Copy address'}
              small
              kind="secondary"
              onPress={async () => {
                await Clipboard.setStringAsync(address);
                setCopied(true);
              }}
              testID="inbox-copy"
            />
            <Button title="New address" small kind="ghost" loading={busy} onPress={reset} testID="inbox-reset" />
          </Row>
          <Text variant="caption" faint>
            Only you should use it: anything sent there is read by Tripley’s AI and counts toward your monthly reads. The email itself isn’t kept; the booking and an attached PDF are.
          </Text>
        </>
      )}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}
