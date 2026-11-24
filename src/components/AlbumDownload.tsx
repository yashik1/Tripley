/** "Download photos": every trip photo you can see, as one zip, a folder per day. */
import { useState } from 'react';

import { Banner, Button, Card, Text } from '@/components/ui';
import { ALBUM_MAX_BYTES, albumFileName, albumNames, buildAlbum } from '@/lib/album';
import { downloadTripPhoto, listAlbumPhotos } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { saveBytesFile } from '@/lib/save-file';

/** realNameOf: people's names as they are (not "You"), since the zip gets shared. */
export function AlbumDownload({ tripId, tripName, realNameOf }: { tripId: string; tripName: string; realNameOf: (id: string) => string }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const run = async () => {
    setError(null);
    setNote(null);
    setProgress({ done: 0, total: 0 });
    try {
      const photos = await listAlbumPhotos(tripId);
      const files = albumNames(photos, realNameOf);
      if (!files.length) {
        setNote('No photos yet. Photos from the feed, the scrapbook and pinned places go in.');
        return;
      }
      setProgress({ done: 0, total: files.length });
      const zip = await buildAlbum(files, downloadTripPhoto, (done, total) => setProgress({ done, total }));
      await saveBytesFile(albumFileName(tripName), zip, 'application/zip');
      setNote(`${files.length} ${files.length === 1 ? 'photo' : 'photos'}, a folder per day.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <Card testID="album-download">
      <Text variant="label">All the photos</Text>
      <Text variant="caption" muted>
        Every photo from the feed, the scrapbook and pinned places that you can see, as one zip file with a folder per day (up to {Math.round(ALBUM_MAX_BYTES / 1024 / 1024)} MB).
      </Text>
      <Button
        title={progress ? (progress.total ? `Downloading ${progress.done} of ${progress.total}…` : 'Finding the photos…') : 'Download photos (zip)'}
        icon="download"
        kind="secondary"
        small
        loading={!!progress}
        onPress={run}
        testID="album-download-button"
      />
      {note ? <Text variant="caption" muted testID="album-note">{note}</Text> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
    </Card>
  );
}
