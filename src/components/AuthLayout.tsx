import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { APP_NAME, APP_TAGLINE } from '@/brand';
import { FONT } from '@/fonts';
import { space, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Field, Row, Screen, Segmented, Stack, Text } from './ui';

/**
 * The app's name with its pin, linking to the home page. The name is set in
 * Shrikhand, like the lettering on an old travel postcard. `inverse` is for a
 * bar in the brand colour: a white name and pin.
 */
export function Brand({ size = 20, onPress, testID, inverse }: { size?: number; onPress?: () => void; testID?: string; inverse?: boolean }) {
  const t = useTheme();
  const pinBg = inverse ? t.primaryText : t.primary;
  const pinFg = inverse ? t.primary : t.primaryText;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${APP_NAME} home page`}
      onPress={onPress ?? (() => router.replace('/'))}
      hitSlop={8}
      testID={testID}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Row gap={6}>
        <View
          style={{
            width: size + 10,
            height: size + 10,
            borderRadius: (size + 10) / 2,
            backgroundColor: pinBg,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Icon name="location" size={size - 4} color={pinFg} />
        </View>
        {/* One weight of the font only, so no bold; a little room on the right for its slant. */}
        <Text
          color={inverse ? t.primaryText : t.text}
          style={{ fontFamily: FONT.brand, fontWeight: '400', fontSize: size + 2, lineHeight: Math.round(size * 1.5), paddingRight: 2 }}>
          {APP_NAME}
        </Text>
      </Row>
    </Pressable>
  );
}

/**
 * Shared frame for sign up, log in and password pages. `tab` adds the
 * "Log in | Sign up" switch at the top, so both are always in plain sight.
 */
export function AuthLayout({ title, subtitle, tab, children }: { title: string; subtitle?: string; tab?: 'log-in' | 'sign-up'; children: ReactNode }) {
  const t = useTheme();
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.xl, paddingVertical: space.lg }}>
        <Stack gap={space.xs}>
          <Brand />
          <Text variant="caption" muted testID="auth-tagline">{APP_TAGLINE}</Text>
        </Stack>
        <View
          style={{
            backgroundColor: t.surface,
            borderColor: t.border,
            borderWidth: 1,
            borderRadius: 20,
            padding: space.xl,
            gap: space.lg,
          }}>
          {tab ? (
            <Segmented
              value={tab}
              onChange={(v) => v !== tab && router.replace(v === 'log-in' ? '/sign-in' : '/sign-up')}
              options={[
                { value: 'log-in', label: 'Log in', testID: 'tab-login' },
                { value: 'sign-up', label: 'Sign up', testID: 'tab-signup' },
              ]}
            />
          ) : null}
          <Stack gap={space.xs}>
            <Text variant="title">{title}</Text>
            {subtitle ? <Text muted>{subtitle}</Text> : null}
          </Stack>
          {children}
        </View>
      </View>
    </Screen>
  );
}

/** A password input with a Show / Hide toggle. */
export function PasswordField({
  label = 'Password',
  value,
  onChangeText,
  onSubmitEditing,
  newPassword,
  hint,
  testID,
}: {
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  onSubmitEditing?: () => void;
  /** A new password (sign up, reset) rather than an existing one. */
  newPassword?: boolean;
  hint?: string;
  testID?: string;
}) {
  const t = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="label" muted>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide password' : 'Show password'}
          onPress={() => setShown((s) => !s)}
          hitSlop={8}>
          <Text variant="caption" color={t.primary} style={{ fontWeight: '600' }}>
            {shown ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
      </Row>
      <Field
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={newPassword ? 'new-password' : 'current-password'}
        textContentType={newPassword ? 'newPassword' : 'password'}
        placeholder={newPassword ? 'At least 8 characters' : 'Your password'}
        hint={hint}
      />
    </View>
  );
}

/** "Text  Link" line under a form, e.g. "New here?  Create an account". */
export function AuthSwitch({ prompt, action, onPress, testID }: { prompt: string; action: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Row gap={6} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
      <Text muted>{prompt}</Text>
      <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} testID={testID}>
        <Text color={t.primary} style={{ fontWeight: '600' }}>{action}</Text>
      </Pressable>
    </Row>
  );
}
