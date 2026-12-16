/**
 * "Share trip": a public link and a card image for social media, without
 * linking any accounts. Each person chooses what their link shows: the
 * basics always, the dates, the day-by-day plan, and up to 12 photos they
 * added themselves. Never: money, bookings, documents, locations, safety
 * cards, other people's names or photos, or where anyone stays.
 *
 * Anyone on the trip can make links; organizers see everyone's and can turn
 * any off. The page and card come from the website (/s/<code>).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, Switch, View } from 'react-native';

import { Banner, Button, Card, Chip, LoadError, Loading, Row, Screen, SectionTitle, Segmented, Stack, Text } from '@/components/ui';
import { APP_SLUG } from '@/brand';
import { shareCardUrl, shareUrl } from '@/config';
import { createTripShare, downloadShareCard, listAlbumPhotos, revokeTripShare } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate, todayISO } from '@/lib/format';
import { keys, usePhotoUrl, useTripShares } from '@/lib/queries';
import { saveBytesFile, shareImageFile } from '@/lib/save-file';
import { INSTAGRAM_URL, intentUrl, SHARE_NETWORKS, shareLinkState, shareText } from '@/lib/share-links';
import { useTripId } from '@/lib/trip-context';
import { useTripData } from '@/lib/trip-hooks';
import { tripStatus } from '@/lib/trip-status';
import type { TripShare } from '@/lib/types';
import { radius, space, useTheme } from '@/theme';

const MAX_PHOTOS = 12;
type CardFormat = 'story' | 'square';

export default function ShareTrip() {
  const t = useTheme();
  const id = useTripId();
  const qc = useQueryClient();
  const { trip, me, nameOf, isOrganizer } = useTripData(id);
  const links = useTripShares(id);
  const album = useQuery({ queryKey: ['albumPhotos', id], queryFn: () => listAlbumPhotos(id), enabled: !!id });
  const past = trip ? tripStatus(trip, todayISO()).kind === 'completed' : false;
  // Dates stay off until the trip has ended, so a post doesn't say when a home is empty.
  const [showDates, setShowDates] = useState<boolean | null>(null);
  const [showPlan, setShowPlan] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<TripShare | null>(null);

  if (links.error && links.data === undefined) return <LoadError what="your links" error={links.error} onRetry={() => void links.refetch()} />;
  if (!trip || links.isLoading) return <Loading />;
  const dates = showDates ?? past;
  const mine = (album.data ?? []).filter((p) => p.by === me).sort((a, b) => b.order - a.order);

  const toggle = (path: string) =>
    setPicked((list) => (list.includes(path) ? list.filter((p) => p !== path) : list.length >= MAX_PHOTOS ? list : [...list, path]));

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run('create', async () => {
      const link = await createTripShare(id, { showDates: dates, showPlan, photos: picked });
      setCurrent(link);
      await qc.invalidateQueries({ queryKey: keys.tripShares(id) });
    });

  const others = (links.data ?? []).filter((l) => l.id !== current?.id);
  return (
    <Screen>
      <Card testID="share-what">
        <Text variant="heading">Share this trip</Text>
        <Text muted>
          Make a picture and a link to post on Instagram, or share anywhere else. Anyone with the link sees the trip’s name, destination, its photo and how many days and stops, plus what you pick below.
        </Text>
        <Text variant="caption" faint>
          Never shown: money, bookings, documents, anyone’s location, safety cards, where you stay, or other people’s names and photos.
        </Text>
      </Card>

      {current ? (
        <ReadyCard link={current} name={trip.name} destination={trip.destination} past={past} onDone={() => setCurrent(null)} />
      ) : (
        <>
          <Card testID="share-options">
            <Option label="Dates" caption={past ? 'When the trip was.' : 'Off for now, so a post doesn’t say when you’re away.'} value={dates} onChange={setShowDates} testID="share-dates" />
            <Option label="The day-by-day plan" caption="Sights, food and events by day. Not where you stay or how you travel." value={showPlan} onChange={setShowPlan} testID="share-plan" />
          </Card>

          <Stack gap={space.sm}>
            <SectionTitle>Your photos ({picked.length}/{MAX_PHOTOS})</SectionTitle>
            {album.isLoading ? <Text muted>Finding your photos…</Text> : null}
            {!album.isLoading && !mine.length ? <Text muted>You haven’t added photos to this trip. The card uses the destination’s photo instead.</Text> : null}
            {mine.length ? (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {mine.slice(0, 48).map((p) => (
                    <PickPhoto key={p.path} path={p.path} order={picked.indexOf(p.path)} onPress={() => toggle(p.path)} />
                  ))}
                </View>
                <Text variant="caption" faint>Only photos you added. The first one you pick goes on the card.</Text>
              </>
            ) : null}
          </Stack>

          <Button title="Create link" icon="link" loading={busy === 'create'} onPress={create} testID="share-create" />
        </>
      )}

      {error ? <Banner tone="danger">{error}</Banner> : null}

      {others.length ? (
        <Stack gap={space.sm} testID="share-links">
          <SectionTitle>{isOrganizer ? 'Public links on this trip' : 'Your public links'}</SectionTitle>
          {isOrganizer ? <Text variant="caption" muted>As an organizer you see everyone’s links and can turn any of them off.</Text> : null}
          {others.map((l) => {
            const st = shareLinkState(l);
            return (
            <Card key={l.id} testID={`share-link-${l.code}`}>
              <Row gap={space.sm} style={{ alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text variant="label">{l.created_by === me ? 'Your link' : `${nameOf(l.created_by)}’s link`}</Text>
                  <Text variant="caption" muted>
                    {[formatDate(l.created_at.slice(0, 10)), l.show_plan ? 'plan' : null, l.show_dates ? 'dates' : null, l.photo_paths.length ? `${l.photo_paths.length} ${l.photo_paths.length === 1 ? 'photo' : 'photos'}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {st.kind === 'live' && st.expiresAt ? (
                    <Text variant="caption" color={t.warning} testID={`share-expiry-${l.code}`}>
                      {`An older, shorter link: it stops working on ${formatDate(st.expiresAt.slice(0, 10))}. Make a new one above to keep sharing.`}
                    </Text>
                  ) : null}
                </View>
                {st.kind !== 'live' ? (
                  <Text variant="caption" muted>{st.kind === 'off' ? 'Turned off' : 'Expired'}</Text>
                ) : (
                  <Row gap={space.xs}>
                    <Button title="Copy" icon="copy" kind="ghost" small onPress={() => void Clipboard.setStringAsync(shareUrl(l.code))} />
                    <Button
                      title="Turn off"
                      kind="secondary"
                      small
                      loading={busy === l.id}
                      onPress={() =>
                        void run(l.id, async () => {
                          await revokeTripShare(l.id);
                          await qc.invalidateQueries({ queryKey: keys.tripShares(id) });
                        })
                      }
                      testID={`share-revoke-${l.code}`}
                    />
                  </Row>
                )}
              </Row>
            </Card>
            );
          })}
          <Text variant="caption" faint>A link you turn off stops working straight away, photos included. Leaving the trip turns off your links.</Text>
        </Stack>
      ) : null}
    </Screen>
  );
}

function Option({ label, caption, value, onChange, testID }: { label: string; caption: string; value: boolean; onChange: (v: boolean) => void; testID: string }) {
  const t = useTheme();
  return (
    <Row gap={space.md}>
      <View style={{ flex: 1 }}>
        <Text variant="label">{label}</Text>
        <Text variant="caption" muted>{caption}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: t.primary, false: t.border }} thumbColor="#fff" accessibilityLabel={label} testID={testID} />
    </Row>
  );
}

function PickPhoto({ path, order, onPress }: { path: string; order: number; onPress: () => void }) {
  const t = useTheme();
  const url = usePhotoUrl(path);
  const on = order >= 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={on ? `Photo ${order + 1}, picked` : 'Photo'}
      style={{ width: '31.5%', aspectRatio: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: t.surfaceAlt, borderWidth: 3, borderColor: on ? t.primary : 'transparent' }}
      testID={`share-photo-${path.split('/').pop()}`}>
      {url.data ? <Image source={{ uri: url.data }} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}
      {on ? (
        <View style={{ position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="caption" color={t.primaryText}>{order + 1}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The link that was just made: the card, Instagram first, then every other way to share it. */
function ReadyCard({ link, name, destination, past, onDone }: { link: TripShare; name: string; destination: string | null; past: boolean; onDone: () => void }) {
  const t = useTheme();
  const [format, setFormat] = useState<CardFormat>('story');
  const [open, setOpen] = useState<'image' | 'link' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = shareUrl(link.code);
  const text = shareText(name, destination, past);
  const fileName = `${APP_SLUG}-${format}.jpg`;

  const copyLink = async () => {
    try {
      await Clipboard.setStringAsync(url);
      return true;
    } catch {
      return false;
    }
  };
  const card = () => downloadShareCard(shareCardUrl(link.code, format));
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  // Instagram: copy the link (for a story's Link sticker), then hand over the picture.
  const toInstagram = () =>
    run('instagram', async () => {
      const copied = await copyLink();
      const how = await shareImageFile(fileName, await card());
      const tip = format === 'story' ? 'In your story, add it with Instagram’s Link sticker.' : 'Posts can’t hold links: put it in your bio or a story.';
      if (how === 'saved') {
        // A computer: the picture downloaded; Instagram's site opens to post it.
        await Linking.openURL(INSTAGRAM_URL).catch(() => undefined);
        setNote(`Picture saved. Post it on Instagram${copied ? '; the link is copied' : ''}. ${tip}`);
      } else {
        setNote(copied ? `Link copied. ${tip}` : tip);
      }
    });

  const shareLinkElsewhere = () =>
    run('more', async () => {
      if (Platform.OS === 'web' && (typeof navigator === 'undefined' || !navigator.share)) {
        if (await copyLink()) setNote('Link copied.');
        return;
      }
      await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text} ${url}` }).catch(() => undefined);
    });

  return (
    <Card testID="share-ready">
      <Text variant="heading">Your link is ready</Text>
      <Text variant="caption" muted testID="share-url">{url}</Text>
      <Segmented
        options={[
          { value: 'story', label: 'Story' },
          { value: 'square', label: 'Post' },
        ]}
        value={format}
        onChange={setFormat}
      />
      <View style={{ alignItems: 'center' }}>
        <Image
          source={{ uri: shareCardUrl(link.code, format) }}
          style={{ width: format === 'story' ? 180 : 240, aspectRatio: format === 'story' ? 9 / 16 : 1, borderRadius: radius.md, backgroundColor: t.surfaceAlt }}
          contentFit="cover"
          accessibilityLabel="The card people will see"
          testID="share-card-preview"
        />
      </View>

      <Button title="Share to Instagram" icon="camera" loading={busy === 'instagram'} onPress={toInstagram} testID="share-instagram" />
      <Text variant="caption" faint>
        {format === 'story'
          ? 'Copies your link, then opens your phone’s share sheet: pick Instagram, then Story, and add the link with the Link sticker.'
          : 'Opens your phone’s share sheet: pick Instagram, then Post. Posts can’t hold links, so put it in your bio.'}
      </Text>
      {note ? <Text variant="caption" color={t.success} testID="share-note">{note}</Text> : null}

      <Row gap={space.sm}>
        <Button title="Share image" icon="photo" kind={open === 'image' ? 'primary' : 'secondary'} small onPress={() => setOpen(open === 'image' ? null : 'image')} style={{ flex: 1 }} testID="share-image-options" />
        <Button title="Share link" icon="link" kind={open === 'link' ? 'primary' : 'secondary'} small onPress={() => setOpen(open === 'link' ? null : 'link')} style={{ flex: 1 }} testID="share-link-options" />
      </Row>

      {open === 'image' ? (
        <Stack gap={space.xs} testID="share-image-list">
          <Button
            title="Share the picture…"
            icon="share"
            kind="ghost"
            small
            loading={busy === 'image'}
            onPress={() =>
              void run('image', async () => {
                const how = await shareImageFile(fileName, await card());
                if (how === 'saved') setNote('Picture saved. Post it from your computer, then add the link.');
              })
            }
            testID="share-image"
          />
          <Button
            title="Save the picture"
            icon="download"
            kind="ghost"
            small
            loading={busy === 'save'}
            onPress={() => void run('save', async () => saveBytesFile(fileName, await card(), 'image/jpeg'))}
            testID="share-save-image"
          />
          <Text variant="caption" faint>Facebook, WhatsApp, Threads, X, Telegram, TikTok and your other apps are in the share sheet.</Text>
        </Stack>
      ) : null}

      {open === 'link' ? (
        <Stack gap={space.xs} testID="share-link-list">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {SHARE_NETWORKS.map((n) => (
              <Chip key={n.key} label={n.label} onPress={() => void Linking.openURL(intentUrl(n.key, url, text))} testID={`share-to-${n.key}`} />
            ))}
          </View>
          <Row gap={space.sm}>
            <Button
              title="Copy link"
              icon="copy"
              kind="ghost"
              small
              onPress={async () => {
                setNote((await copyLink()) ? 'Link copied.' : null);
              }}
              style={{ flex: 1 }}
              testID="share-copy-link"
            />
            <Button title="More apps…" icon="share" kind="ghost" small onPress={() => void shareLinkElsewhere()} style={{ flex: 1 }} testID="share-link-button" />
          </Row>
        </Stack>
      ) : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Text variant="caption" faint>Turn the link off any time below.</Text>
      <Row gap={space.sm}>
        <Button title="Open the page" icon="explore" kind="ghost" small onPress={() => void Linking.openURL(url)} testID="share-open" />
        <Button title="Make another" kind="ghost" small onPress={onDone} />
      </Row>
    </Card>
  );
}
