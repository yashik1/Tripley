/**
 * What a document is, who sees it and when it runs out: used when adding a
 * document and when the person who added it edits those details.
 */
import { useState } from 'react';

import { DateTimeField } from '@/components/DateTimeField';
import { Button, Card, Chip, Row, Stack, Text } from '@/components/ui';
import { DOCUMENT_CATEGORIES, documentCategoryInfo } from '@/lib/documents';
import { isISODate } from '@/lib/format';
import type { DocumentCategory } from '@/lib/types';
import { space } from '@/theme';

export type DocumentDetailsValue = { category: DocumentCategory; private: boolean; expiresOn: string | null };

export function DocumentDetails({
  initial,
  submitLabel,
  busy,
  privacyLocked,
  onSubmit,
  onCancel,
}: {
  initial?: Partial<DocumentDetailsValue>;
  submitLabel: string;
  busy?: boolean;
  /** A private booking's documents stay private. */
  privacyLocked?: boolean;
  onSubmit: (v: DocumentDetailsValue) => void;
  onCancel: () => void;
}) {
  const [category, setCategory] = useState<DocumentCategory>(initial?.category ?? 'other');
  const [onlyMe, setOnlyMe] = useState(initial?.private ?? documentCategoryInfo(initial?.category).privateByDefault);
  // Whether the person chose who sees it; until then it follows the category.
  const [chosePrivacy, setChosePrivacy] = useState(initial?.private !== undefined);
  const [expires, setExpires] = useState(initial?.expiresOn ?? '');
  const expiryError = expires.trim() && !isISODate(expires.trim()) ? 'Pick a date, or leave it empty.' : null;

  return (
    <Card testID="doc-details">
      <Text variant="label">What is it?</Text>
      <Row style={{ flexWrap: 'wrap' }} gap={space.xs}>
        {DOCUMENT_CATEGORIES.map((c) => (
          <Chip
            key={c.value}
            label={`${c.emoji} ${c.label}`}
            selected={category === c.value}
            onPress={() => {
              setCategory(c.value);
              if (!chosePrivacy && !privacyLocked) setOnlyMe(c.privateByDefault);
            }}
            testID={`doc-category-${c.value}`}
          />
        ))}
      </Row>
      <Stack gap={space.xs}>
        <Text variant="label">Who can open it</Text>
        <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
          <Chip
            label="Everyone on the trip"
            selected={!onlyMe}
            onPress={() => {
              if (privacyLocked) return;
              setOnlyMe(false);
              setChosePrivacy(true);
            }}
            testID="doc-share-everyone"
          />
          <Chip
            label="Only me"
            selected={onlyMe}
            onPress={() => {
              setOnlyMe(true);
              setChosePrivacy(true);
            }}
            testID="doc-share-only-me"
          />
        </Row>
        {privacyLocked ? <Text variant="caption" faint>It’s attached to a private booking, so only you can open it.</Text> : null}
        {!privacyLocked && onlyMe && documentCategoryInfo(category).privateByDefault ? (
          <Text variant="caption" faint>ID, visa and health papers start as “Only me”. You can still share them.</Text>
        ) : null}
      </Stack>
      <DateTimeField
        mode="date"
        label="Expires (optional)"
        value={expires}
        onChangeText={setExpires}
        placeholder="YYYY-MM-DD"
        hint="For a passport, visa or insurance: you’ll see a warning before it runs out."
        error={expiryError}
        testID="doc-expires"
      />
      <Row gap={space.sm}>
        <Button
          title={submitLabel}
          small
          icon="check"
          loading={busy}
          disabled={!!expiryError}
          onPress={() => onSubmit({ category, private: privacyLocked ? true : onlyMe, expiresOn: expires.trim() || null })}
          testID="doc-details-save"
          style={{ flex: 1 }}
        />
        <Button title="Cancel" small kind="ghost" onPress={onCancel} testID="doc-details-cancel" />
      </Row>
    </Card>
  );
}
