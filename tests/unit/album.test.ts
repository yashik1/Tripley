import { strFromU8, strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { albumFileName, albumNames, buildAlbum, type AlbumPhoto } from '../../src/lib/album';

const names: Record<string, string> = { ana: 'Ana Costa', ben: 'Ben / "B" Ortiz' };
const nameOf = (id: string) => names[id] ?? 'Former member';

describe('album file names', () => {
  it('a folder per day, numbered in order, with who added it', () => {
    const photos: AlbumPhoto[] = [
      { path: 't/b.jpg', day: '2026-12-02', by: 'ben', order: 2 },
      { path: 't/a.jpeg', day: '2026-12-02', by: 'ana', order: 1 },
      { path: 't/c.png', day: '2026-12-01', by: 'ana', order: 5 },
      { path: 't/d.webp', day: 'nonsense', by: null, order: 1 },
      { path: 't/a.jpeg', day: '2026-12-02', by: 'ana', order: 1 }, // the same photo twice: once
    ];
    expect(albumNames(photos, nameOf)).toEqual([
      { path: 't/c.png', name: '2026-12-01/01 Ana Costa.png' },
      { path: 't/a.jpeg', name: '2026-12-02/01 Ana Costa.jpg' },
      { path: 't/b.jpg', name: '2026-12-02/02 Ben B Ortiz.jpg' },
      { path: 't/d.webp', name: 'undated/01 Someone.webp' },
    ]);
  });

  it('a safe zip name', () => {
    expect(albumFileName('Lisbon: the sequel')).toBe('Lisbon the sequel photos.zip');
    expect(albumFileName('  ')).toBe('Trip photos.zip');
  });
});

describe('building the zip', () => {
  const files = [
    { path: 'p1', name: '2026-12-01/01 Ana.jpg' },
    { path: 'p2', name: '2026-12-02/01 Ben.jpg' },
  ];
  const fake = async (path: string) => strToU8(`photo ${path}`);

  it('every photo in its folder, with progress', async () => {
    const seen: string[] = [];
    const zip = await buildAlbum(files, fake, (done, total) => seen.push(`${done}/${total}`));
    const out = unzipSync(zip);
    expect(Object.keys(out).sort()).toEqual(['2026-12-01/01 Ana.jpg', '2026-12-02/01 Ben.jpg']);
    expect(strFromU8(out['2026-12-02/01 Ben.jpg'])).toBe('photo p2');
    expect(seen).toEqual(['1/2', '2/2']);
  });

  it('stops past the size limit, and a failed download fails the zip', async () => {
    await expect(buildAlbum(files, fake, undefined, 10)).rejects.toThrow(/more than 0 MB/);
    await expect(buildAlbum(files, async () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  });
});
