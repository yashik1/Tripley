import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { isValidIban, type PaymentHandles } from '@/lib/payment-links';
import { filledMethods, methodGroups, paymentMethod, withoutMethod, type PaymentMethod, type PaymentMethodId, type PaymentRegion } from '@/lib/payment-methods';
import { radius, space, tints, useTheme } from '@/theme';
import { Icon } from './Icon';
import { Card, Divider, Field, IconButton, ListRow, Row, Stack, Text } from './ui';

// A colour per country, so the list is quick to scan (teal, coral, yellow, sky).
const REGION_TINT: Record<PaymentRegion, number> = { India: 1, 'United States': 3, 'Europe & UK': 0, Brazil: 2, Thailand: 1, Anywhere: 2 };

/** The method's first letter on its country's colour. */
function MethodBadge({ method }: { method: PaymentMethod }) {
  const t = useTheme();
  const c = tints(t)[REGION_TINT[method.region]];
  return (
    <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontWeight: '800', fontSize: 16 }} color={c.fg}>{method.name[0]}</Text>
    </View>
  );
}

/**
 * "How friends can pay you" on the Profile: the methods you use, each with its
 * field, and a dropdown to add another (your currency's country first).
 */
export function PaymentMethods({
  handles,
  onChange,
  currency,
}: {
  handles: PaymentHandles;
  onChange: (next: PaymentHandles) => void;
  currency: string;
}) {
  const t = useTheme();
  // On screen: what was filled in when the page opened, then whatever you add or remove.
  const [shown, setShown] = useState<PaymentMethodId[]>(() => filledMethods(handles));
  const [justAdded, setJustAdded] = useState<PaymentMethodId | null>(null);
  const [open, setOpen] = useState(false);
  const groups = methodGroups(currency, shown);

  const add = (id: PaymentMethodId) => {
    setShown((s) => [...s, id]);
    setJustAdded(id);
    setOpen(false);
  };
  const remove = (id: PaymentMethodId) => {
    setShown((s) => s.filter((x) => x !== id));
    onChange(withoutMethod(handles, id));
  };

  return (
    <Stack gap={space.sm}>
      {shown.length ? (
        <Card>
          {shown.map((id, i) => {
            const m = paymentMethod(id);
            return (
              <View key={id} style={{ gap: space.md }} testID={`payment-${id}`}>
                {i > 0 ? <Divider /> : null}
                <Row gap={space.md}>
                  <MethodBadge method={m} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontWeight: '700' }}>{m.name}</Text>
                    <Text variant="caption" muted>{m.hint}</Text>
                  </View>
                  <IconButton icon="close" size={20} color={t.textMuted} label={`Remove ${m.name}`} onPress={() => remove(id)} testID={`remove-payment-${id}`} />
                </Row>
                {m.fields.map((f, j) => (
                  <Field
                    key={f.key}
                    label={f.label}
                    testID={`handle-${f.key}`}
                    value={handles[f.key] ?? ''}
                    onChangeText={(v) => onChange({ ...handles, [f.key]: v })}
                    placeholder={f.placeholder}
                    autoFocus={justAdded === id && j === 0}
                    autoCapitalize={f.key === 'iban' ? 'characters' : f.key === 'iban_name' ? 'words' : 'none'}
                    autoCorrect={false}
                    multiline={f.key === 'other'}
                    error={f.key === 'iban' && (handles.iban ?? '').trim() && !isValidIban(handles.iban) ? 'That IBAN doesn’t look right. Check the digits.' : null}
                  />
                ))}
              </View>
            );
          })}
        </Card>
      ) : (
        <Text variant="caption" muted testID="payment-none">None yet. Add the apps friends can use to pay you.</Text>
      )}

      {groups.length ? (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((o) => !o)}
            testID="add-payment-method"
            style={({ pressed }) => ({
              minHeight: 48,
              borderRadius: radius.sm + 2,
              borderWidth: 1.5,
              borderColor: open ? t.primary : t.border,
              backgroundColor: t.field,
              paddingHorizontal: space.md,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              opacity: pressed ? 0.85 : 1,
            })}>
            <Icon name="add" size={20} color={t.primary} />
            <Text style={{ flex: 1, fontWeight: '600' }} color={t.primary}>
              {shown.length ? 'Add another way to get paid' : 'Add a way to get paid'}
            </Text>
            <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
              <Icon name="chevronDown" size={22} color={t.textMuted} />
            </View>
          </Pressable>
          {open ? (
            <Card style={{ marginTop: space.xs, paddingVertical: space.sm, gap: 0 }} testID="payment-method-list">
              {groups.map((g) => (
                <View key={g.region}>
                  <Text variant="caption" faint style={{ fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: space.sm }}>
                    {g.region}
                  </Text>
                  {g.methods.map((m) => (
                    <ListRow key={m.id} left={<MethodBadge method={m} />} title={m.name} subtitle={m.hint} onPress={() => add(m.id)} testID={`method-${m.id}`} />
                  ))}
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      ) : null}
    </Stack>
  );
}
