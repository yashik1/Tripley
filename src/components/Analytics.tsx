/**
 * The one question about usage analytics (asked once, on the home screen) and
 * the switch in Profile. Neither shows unless analytics is set up for this
 * build (EXPO_PUBLIC_POSTHOG_KEY). See src/lib/analytics-core.ts for what is sent.
 */
import { useEffect, useState } from 'react';

import { APP_NAME } from '@/brand';
import { analyticsAvailable, getConsent, onConsentChange, setConsent } from '@/lib/analytics';
import type { Consent } from '@/lib/analytics-core';
import { space } from '@/theme';
import { Button, Card, Row, Segmented, Text } from './ui';

export const ANALYTICS_WHAT = 'Which screens and features get used, so we know what to improve. Never your trips, bills, location or anything you type, and not linked to your account.';

function useConsent(): Consent | undefined {
  const [consent, setLocal] = useState<Consent | undefined>(undefined);
  useEffect(() => {
    if (!analyticsAvailable) return;
    let live = true;
    getConsent().then((c) => live && setLocal(c));
    const off = onConsentChange((c) => setLocal(c));
    return () => {
      live = false;
      off();
    };
  }, []);
  return consent;
}

/** Asked once: shown until the person answers. */
export function AnalyticsPrompt() {
  const consent = useConsent();
  if (!analyticsAvailable || consent !== null) return null;
  return (
    <Card testID="analytics-prompt">
      <Text variant="heading">{`Help improve ${APP_NAME}?`}</Text>
      <Text muted>{`Share anonymous usage: ${ANALYTICS_WHAT.charAt(0).toLowerCase()}${ANALYTICS_WHAT.slice(1)} You can change this in Profile.`}</Text>
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        <Button title="Yes, share usage" small onPress={() => setConsent('yes')} testID="analytics-yes" />
        <Button title="No thanks" kind="secondary" small onPress={() => setConsent('no')} testID="analytics-no" />
      </Row>
    </Card>
  );
}

/** The switch in Profile. */
export function AnalyticsSetting() {
  const consent = useConsent();
  if (!analyticsAvailable || consent === undefined) return null;
  return (
    <Card testID="analytics-setting">
      <Text variant="heading">Share anonymous usage</Text>
      <Text variant="caption" muted>
        {ANALYTICS_WHAT}
      </Text>
      <Segmented
        options={[
          { value: 'yes', label: 'On' },
          { value: 'no', label: 'Off' },
        ]}
        value={consent === 'yes' ? 'yes' : 'no'}
        onChange={(v) => setConsent(v)}
      />
    </Card>
  );
}
