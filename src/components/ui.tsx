/**
 * Spasso's small UI kit: consistent spacing, type and colors in light and dark mode.
 */
import { Image } from 'expo-image';
import { Children, useContext, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  useWindowDimensions,
  View,
  type AccessibilityRole,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { FONT } from '@/fonts';
import { errorMessage, isNetworkError } from '@/lib/errors';
import { paperOf, STICKERS } from '@/lib/postcard-colours';
import { colorFor, radius, space, useTheme, type Theme } from '@/theme';
import { ContentSheet, PageBackdrop, ScreenBackdropContext } from './Backdrop';
import { Icon, type IconName } from './Icon';
import { PaperContext, PaperDoodles } from './Paper';

// ------------------------------------------------------------------ layout

export function Screen({
  children,
  scroll = true,
  padded = true,
  edges = ['bottom'],
  footer,
  refreshControl,
  backdropReveal = 0,
  paper,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: Edge[];
  footer?: ReactNode;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  /** Inside a trip with a photo: how many px at the top let the photo show through (the overview, behind its cover). */
  backdropReveal?: number;
  /** Warm doodled paper behind the page (home; every trip screen gets it from the trip layout). */
  paper?: boolean;
}) {
  const t = useTheme();
  const onPaper = useContext(PaperContext);
  const papered = paper ?? onPaper;
  const page = papered ? paperOf(t) : null;
  // Inside a trip: its photo as the page background (src/components/Backdrop.tsx).
  const backdrop = useContext(ScreenBackdropContext);
  // A more generous canvas on larger screens without stretching reading
  // layouts across an ultrawide monitor.
  const { width } = useWindowDimensions();
  const contentWidth = width >= 1440 ? 1240 : width >= 1024 ? 1160 : width >= 768 ? 920 : 820;
  const pagePadding = width < 390 ? 16 : width >= 1024 ? 28 : 22;
  const content = (
    <View style={[styles.content, { maxWidth: contentWidth }, padded && { paddingHorizontal: pagePadding, paddingVertical: 24 }]}>
      {backdrop ? <ContentSheet reveal={backdropReveal} paper={papered} /> : null}
      {children}
    </View>
  );
  return (
    <PaperContext.Provider value={papered}>
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: page?.bg ?? t.bg }}>
      {backdrop ? <PageBackdrop url={backdrop} paper={papered} /> : page ? <PaperDoodles color={page.dot} id="screen-dots" /> : null}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={refreshControl}>
          {content}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{content}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { borderTopColor: page?.line ?? t.border, backgroundColor: t.surface }]}>
          <View style={{ width: '100%', maxWidth: contentWidth, alignSelf: 'center', gap: space.sm }}>{footer}</View>
        </View>
      ) : null}
    </SafeAreaView>
    </PaperContext.Provider>
  );
}

export function Row({
  children,
  gap = space.sm,
  style,
  align = 'center',
}: {
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  align?: ViewStyle['alignItems'];
}) {
  return <View style={[{ flexDirection: 'row', alignItems: align, gap }, style]}>{children}</View>;
}

export function Stack({ children, gap = space.md, style, testID }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View style={[{ gap }, style]} testID={testID}>
      {children}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  raised,
  testID,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  /** A stronger shadow for the one card that should stand out. */
  raised?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  // On paper, cards get a warm edge to match it.
  const line = useContext(PaperContext) ? paperOf(t).line : t.border;
  const base = [styles.card, { backgroundColor: t.surface, borderColor: line, boxShadow: raised ? t.shadowRaised : t.shadow }, style];
  if (!onPress) return <View style={base} testID={testID}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, pressed && { opacity: 0.92, transform: [{ scale: 0.985 }] }]}>
      {children}
    </Pressable>
  );
}

/**
 * A frosted panel, for things that sit over the map. Pass `theme` when the
 * panel follows something other than the app's theme (the sun at a trip's
 * destination, on the home map).
 */
export function Glass({
  children,
  style,
  theme,
  testID,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  theme?: Theme;
  testID?: string;
}) {
  const own = useTheme();
  const t = theme ?? own;
  return (
    <View
      testID={testID}
      style={[styles.glass, frost, { backgroundColor: t.glass, borderColor: t.glassBorder, boxShadow: t.scheme === 'light' ? t.shadow : 'none' }, style]}>
      {children}
    </View>
  );
}
// The web blurs what's behind a glass panel; phones show it slightly see-through.
const frost = Platform.OS === 'web' ? ({ backdropFilter: 'blur(18px) saturate(1.2)' } as unknown as ViewStyle) : null;

export function Divider() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
}

// ------------------------------------------------------------------ text

type TextVariant = 'title' | 'heading' | 'body' | 'label' | 'caption' | 'money';

export function Text({
  children,
  variant = 'body',
  muted,
  faint,
  color,
  style,
  numberOfLines,
  center,
  testID,
  accessibilityRole,
  onPress,
}: {
  children: ReactNode;
  testID?: string;
  /** e.g. 'header' for headings screen readers can jump between, or 'link'. */
  accessibilityRole?: AccessibilityRole;
  onPress?: () => void;
  variant?: TextVariant;
  muted?: boolean;
  faint?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  center?: boolean;
}) {
  const t = useTheme();
  return (
    <RNText
      testID={testID}
      accessibilityRole={accessibilityRole}
      onPress={onPress}
      numberOfLines={numberOfLines}
      style={[
        textStyles[variant],
        { color: color ?? (faint ? t.textFaint : muted ? t.textMuted : t.text) },
        center && { textAlign: 'center' },
        style,
      ]}>
      {children}
    </RNText>
  );
}

const textStyles = StyleSheet.create({
  title: { fontFamily: FONT.sans, fontSize: 30, lineHeight: 36, fontWeight: '600', letterSpacing: -0.9 },
  heading: { fontFamily: FONT.sans, fontSize: 19, lineHeight: 25, fontWeight: '600', letterSpacing: -0.3 },
  body: { fontFamily: FONT.sans, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: FONT.sans, fontSize: 14, fontWeight: '600' },
  caption: { fontFamily: FONT.sans, fontSize: 13, lineHeight: 18 },
  // Amounts in the mono face, so digits line up.
  money: { fontFamily: FONT.mono, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: -0.2 },
});

// ------------------------------------------------------------------ controls

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'sunshine';

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  small,
  style,
  testID,
}: {
  title: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const t = useTheme();
  const { bg, fg, border } = buttonColors(t, kind);
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      // Also what tells screen readers on the web that it's off.
      disabled={!!inactive}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, borderColor: border },
        kind === 'primary' && !inactive && { boxShadow: t.glow },
        pressed && !inactive && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        inactive && { opacity: 0.5 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Row gap={space.sm} style={{ justifyContent: 'center' }}>
          {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
          <RNText style={[styles.buttonText, small && { fontSize: 14 }, { color: fg }]}>{title}</RNText>
        </Row>
      )}
    </Pressable>
  );
}

function buttonColors(t: Theme, kind: ButtonKind) {
  switch (kind) {
    case 'primary':
      return { bg: t.primary, fg: t.primaryText, border: t.primary };
    case 'secondary':
      return { bg: t.surface, fg: t.text, border: t.border };
    case 'ghost':
      return { bg: 'transparent', fg: t.primary, border: 'transparent' };
    case 'danger':
      return { bg: t.dangerSoft, fg: t.danger, border: t.dangerSoft };
    case 'sunshine':
      // The sunshine sticker: for the main button on a bar in the brand colour.
      return { bg: STICKERS.sunshine.bg, fg: STICKERS.sunshine.fg, border: STICKERS.sunshine.bg };
  }
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  size = 22,
  testID,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [{ padding: 6, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={size} color={color ?? t.text} />
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  ...input
}: TextInputProps & { label?: string; hint?: string; error?: string | null; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  // A brand-colour ring while you type.
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? <Text variant="label" muted>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.textFaint}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          styles.input,
          { backgroundColor: t.field, borderColor: error ? t.danger : focused ? t.primary : t.border, color: t.text },
          focused && !error && { boxShadow: `0px 0px 0px 3px ${t.primarySoft}` },
          input.multiline && { minHeight: 80, textAlignVertical: 'top' },
        ]}
      />
      {error ? (
        <Text variant="caption" color={t.danger}>{error}</Text>
      ) : hint ? (
        <Text variant="caption" faint>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  color,
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  testID?: string;
}) {
  const t = useTheme();
  const c = color ?? t.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? c : t.surface,
          borderColor: selected ? c : t.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <RNText style={{ fontFamily: FONT.sans, color: selected ? (color ? '#fff' : t.primaryText) : t.text, fontSize: 14, fontWeight: selected ? '600' : '500' }}>{label}</RNText>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; testID?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: t.surfaceAlt }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={o.testID}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, active && { backgroundColor: t.primary, boxShadow: t.glow }]}>
            <RNText style={{ fontFamily: FONT.sans, color: active ? t.primaryText : t.textMuted, fontWeight: active ? '600' : '500' }}>{o.label}</RNText>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ people

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function Avatar({
  id,
  name,
  url,
  size = 36,
  dimmed,
  ring,
}: {
  id: string;
  name: string;
  url?: string | null;
  size?: number;
  dimmed?: boolean;
  ring?: string;
}) {
  const bg = colorFor(id);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: dimmed ? 0.4 : 1,
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
        overflow: 'hidden',
      }}>
      {url ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} />
      ) : (
        <RNText style={{ fontFamily: FONT.sans, color: '#fff', fontWeight: '600', fontSize: size * 0.38 }}>{initials(name)}</RNText>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ feedback

/** True when children are only strings/numbers (which must sit inside <Text> on native). */
function isTextOnly(children: ReactNode): boolean {
  const list = Children.toArray(children);
  return list.length > 0 && list.every((c) => typeof c === 'string' || typeof c === 'number');
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
  icon,
}: {
  tone?: 'info' | 'warning' | 'success' | 'danger';
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  const t = useTheme();
  const map = {
    info: [t.primarySoft, t.primary],
    warning: [t.warningSoft, t.warning],
    success: [t.successSoft, t.success],
    danger: [t.dangerSoft, t.danger],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Row align="flex-start" gap={space.sm}>
        {icon ? <Icon name={icon} size={18} color={fg} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          {title ? <Text variant="label" color={fg}>{title}</Text> : null}
          {isTextOnly(children) ? <Text variant="caption" color={t.text}>{children}</Text> : children}
        </View>
      </Row>
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name={icon} size={28} color={t.primary} />
      </View>
      <Text variant="heading" center>{title}</Text>
      {body ? <Text muted center>{body}</Text> : null}
      {action}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.empty, { flex: 1, backgroundColor: t.bg }]}>
      <ActivityIndicator color={t.primary} size="large" />
      {label ? <Text muted>{label}</Text> : null}
    </View>
  );
}

/**
 * When something couldn't load: what, why (offline, or the server's reason)
 * and "Try again". Every data screen shows this instead of an empty page.
 */
export function LoadError({
  what,
  error,
  onRetry,
  back,
}: {
  /** "this bill", "your trips"… */
  what: string;
  error?: unknown;
  onRetry?: () => void;
  /** A way out when the page itself can't show (e.g. "My trips"). */
  back?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  const offline = isNetworkError(error);
  return (
    <View style={[styles.empty, { flex: 1, backgroundColor: t.bg }]} testID="load-error" accessibilityRole="alert">
      <View style={[styles.emptyIcon, { backgroundColor: offline ? t.surfaceAlt : t.dangerSoft }]}>
        <Icon name={offline ? 'cloudOff' : 'refresh'} size={28} color={offline ? t.textMuted : t.danger} />
      </View>
      <Text variant="heading" center>{`Couldn't load ${what}`}</Text>
      <Text muted center>
        {offline ? "You're offline and it isn't saved on this device yet. Try again when you're back online." : errorMessage(error)}
      </Text>
      {onRetry ? <Button title="Try again" icon="refresh" onPress={onRetry} testID="load-retry" /> : null}
      {back ? <Button title={back.label} kind="ghost" onPress={back.onPress} /> : null}
    </View>
  );
}

/**
 * Inside a page that shows other things too: a "Couldn't load … Try again"
 * banner when a list failed and there's no saved copy to show instead.
 */
export function QueryError({ what, query }: { what: string; query: { error: unknown; data?: unknown; refetch: () => unknown } }) {
  if (!query.error || query.data !== undefined) return null;
  const offline = isNetworkError(query.error);
  return (
    <Banner
      tone={offline ? 'warning' : 'danger'}
      icon={offline ? 'cloudOff' : undefined}
      title={`Couldn't load ${what}`}
      action={<Button title="Try again" small kind="secondary" icon="refresh" onPress={() => void query.refetch()} testID="load-retry" />}>
      {offline ? "You're offline and it isn't saved on this device yet." : errorMessage(query.error)}
    </Banner>
  );
}

/** A spinner while loading, or LoadError once it has failed. */
export function LoadingOr({ error, what, onRetry, back }: { error: unknown; what: string; onRetry?: () => void; back?: { label: string; onPress: () => void } }) {
  return error ? <LoadError what={what} error={error} onRetry={onRetry} back={back} /> : <Loading />;
}

/** A quiet label above a group, in the mono face (like the labels on the map). */
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
      <Text variant="label" accessibilityRole="header" style={styles.sectionTitle}>
        {children}
      </Text>
      {action}
    </Row>
  );
}

export function ListRow({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron,
  testID,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const body = (
    <Row gap={space.md} style={{ paddingVertical: space.md }}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        {typeof title === 'string' ? <Text variant="body" style={{ fontWeight: '500' }} numberOfLines={1}>{title}</Text> : title}
        {subtitle ? (typeof subtitle === 'string' ? <Text variant="caption" muted numberOfLines={2}>{subtitle}</Text> : subtitle) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron" size={16} color={t.textFaint} /> : null}
    </Row>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.7 }}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: 20, width: '100%', alignSelf: 'center' },
  padded: { paddingHorizontal: 22, paddingVertical: 24 },
  footer: { padding: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: space.sm },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: space.md },
  glass: { borderRadius: radius.lg, borderWidth: 1, padding: space.lg, gap: space.md, overflow: 'hidden' },
  sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2, flexShrink: 1 },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  buttonSmall: { minHeight: 36, paddingHorizontal: space.md },
  buttonText: { fontFamily: FONT.sans, fontSize: 16, fontWeight: '600' },
  input: {
    fontFamily: FONT.sans,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 16,
  },
  chip: { paddingHorizontal: space.md, paddingVertical: 9, borderRadius: radius.sm, borderWidth: 1 },
  segmented: { flexDirection: 'row', borderRadius: radius.md, padding: 3 },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 11 },
  banner: { borderRadius: radius.lg, padding: space.lg },
  empty: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
