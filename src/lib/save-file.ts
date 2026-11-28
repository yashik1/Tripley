/**
 * Save a text file on a phone: written to the app's cache, then offered in the
 * share sheet (save to Files or Drive, email it, open it in a spreadsheet app).
 */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function saveTextFile(name: string, text: string, mime: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing files isn’t available on this device.');
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name, UTI: mime === 'text/csv' ? 'public.comma-separated-values-text' : undefined });
}

/** Save a binary file (a zip) on a phone: written to the cache, then the share sheet. */
export async function saveBytesFile(name: string, bytes: Uint8Array, mime: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing files isn’t available on this device.');
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name, UTI: mime === 'application/zip' ? 'public.zip-archive' : undefined });
}

/** Share a JPEG through the share sheet (Instagram, TikTok, WhatsApp… or save to Photos). */
export async function shareImageFile(name: string, bytes: Uint8Array): Promise<'shared' | 'saved'> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing files isn’t available on this device.');
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, { mimeType: 'image/jpeg', dialogTitle: name, UTI: 'public.jpeg' });
  return 'shared';
}
