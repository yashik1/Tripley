/**
 * Send feedback to the Tripley team: a message, and a screenshot if it helps.
 * Along with it go the screen it came from (as a route, no ids), the app
 * version and the platform. Nothing about trips, bills or locations.
 */
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { Banner, Button, Card, Field, Row, Screen, Stack, Text } from '@/components/ui';
import { sendFeedback } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { FEEDBACK_MAX, feedbackPlatform, feedbackVersion, routePattern } from '@/lib/feedback';
import { pickPhoto } from '@/lib/photos';
import { radius, space } from '@/theme';

export default function Feedback() {
  const params = useLocalSearchParams<{ from?: string }>();
  const screen = routePattern(params.from) ?? '/feedback';
  const version = feedbackVersion(Constants.expoConfig?.version);
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const pick = async () => {
    setError(null);
    try {
      const uri = await pickPhoto(false);
      if (uri) setShot(uri);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      await sendFeedback({ message, screen, appVersion: version, platform: feedbackPlatform(Platform.OS), screenshotUri: shot });
      setSent(true);
      setMessage('');
      setShot(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <Button
          title="Send"
          icon="send"
          onPress={send}
          loading={busy}
          disabled={!message.trim() || message.length > FEEDBACK_MAX}
          testID="feedback-send"
        />
      }>
      <Stack gap={space.sm}>
        <Text variant="title">Tell us what you think</Text>
        <Text muted>What works, what doesn’t, what you’d like Tripley to do. We read every message.</Text>
      </Stack>

      {sent ? (
        <View testID="feedback-sent">
          <Banner tone="success">Thank you! Your feedback is with the Tripley team.</Banner>
        </View>
      ) : null}

      <Field
        label="Your feedback"
        value={message}
        onChangeText={(v) => {
          setMessage(v);
          setSent(false);
        }}
        multiline
        maxLength={FEEDBACK_MAX}
        placeholder="The map took a while to load when…"
        hint={message.length > FEEDBACK_MAX - 200 ? `${FEEDBACK_MAX - message.length} characters left` : undefined}
        testID="feedback-message"
      />

      <Card>
        <Text variant="label">Screenshot (optional)</Text>
        {shot ? (
          <Stack gap={space.sm}>
            <View style={{ borderRadius: radius.md, overflow: 'hidden' }}>
              <Image source={{ uri: shot }} style={{ width: '100%', height: 220 }} contentFit="contain" accessibilityLabel="Your screenshot" />
            </View>
            <Row gap={space.sm}>
              <Button title="Change" kind="secondary" small onPress={pick} />
              <Button title="Remove" kind="ghost" small icon="trash" onPress={() => setShot(null)} testID="feedback-shot-remove" />
            </Row>
          </Stack>
        ) : (
          <Button title="Add a screenshot" icon="photo" kind="secondary" small onPress={pick} testID="feedback-shot" />
        )}
        <Text variant="caption" muted>Check it shows nothing you’d rather keep private.</Text>
      </Card>

      {error ? <Banner tone="danger">{error}</Banner> : null}

      <Text variant="caption" muted testID="feedback-context">
        {`Sent with it: the screen you came from, the app version${version ? ` (${version})` : ''} and your device type. Nothing about your trips, bills or location.`}
      </Text>
    </Screen>
  );
}
