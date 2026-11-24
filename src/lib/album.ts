/**
 * Download a trip's photos as one zip: a folder per day, files named by
 * order and who added them ("2026-12-02/03 Ana Costa.jpg"). Pure apart from
 * the injected downloader, so it can be unit tested.
 */
import { zipSync, type Zippable } from 'fflate';

/** The most a single download may hold. */
export const ALBUM_MAX_BYTES = 300 * 1024 * 1024;

export type AlbumPhoto = { path: string; day: string; by: string | null; order: number };

const clean = (s: string) =>
  s
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
const extension = (path: string) => (/\.(jpe?g|png|webp)$/i.exec(path)?.[1].toLowerCase().replace('jpeg', 'jpg') ?? 'jpg');

/** Photos in day order, each with its file name in the zip (unique). */
export function albumNames(photos: AlbumPhoto[], nameOf: (id: string) => string): { path: string; name: string }[] {
  const sorted = [...photos].sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order || a.path.localeCompare(b.path));
  const seen = new Map<string, number>();
  const used = new Set<string>();
  const out: { path: string; name: string }[] = [];
  for (const p of sorted) {
    if (out.some((o) => o.path === p.path)) continue;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(p.day) ? p.day : 'undated';
    const n = (seen.get(day) ?? 0) + 1;
    seen.set(day, n);
    const who = p.by ? clean(nameOf(p.by)) || 'Someone' : 'Someone';
    let name = `${day}/${String(n).padStart(2, '0')} ${who}.${extension(p.path)}`;
    for (let k = 2; used.has(name); k += 1) name = `${day}/${String(n).padStart(2, '0')} ${who} ${k}.${extension(p.path)}`;
    used.add(name);
    out.push({ path: p.path, name });
  }
  return out;
}

/** A zip file name for the trip: "Lisbon photos.zip". */
export function albumFileName(tripName: string): string {
  return `${clean(tripName) || 'Trip'} photos.zip`;
}

/**
 * Fetch each photo (in order, reporting progress) and zip them, stored
 * without recompressing (photos are already compressed). Stops with an
 * error past ALBUM_MAX_BYTES.
 */
export async function buildAlbum(
  files: { path: string; name: string }[],
  download: (path: string) => Promise<Uint8Array>,
  onProgress?: (done: number, total: number) => void,
  maxBytes = ALBUM_MAX_BYTES,
): Promise<Uint8Array> {
  const zip: Zippable = {};
  let bytes = 0;
  for (let i = 0; i < files.length; i += 1) {
    const data = await download(files[i].path);
    bytes += data.byteLength;
    if (bytes > maxBytes) throw new Error(`That’s more than ${Math.round(maxBytes / 1024 / 1024)} MB of photos. Download a few days at a time.`);
    zip[files[i].name] = [data, { level: 0 }];
    onProgress?.(i + 1, files.length);
  }
  return zipSync(zip);
}
