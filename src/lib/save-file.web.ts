/** Save a text file in the browser: it downloads with the given name. */
export async function saveTextFile(name: string, text: string, mime: string): Promise<void> {
  download(name, new Blob([text], { type: `${mime};charset=utf-8` }));
}

/**
 * Share a JPEG from the browser: the device's share sheet where it can take
 * files (phones), otherwise it downloads.
 */
export async function shareImageFile(name: string, bytes: Uint8Array): Promise<'shared' | 'saved'> {
  const file = new File([bytes as BlobPart], name, { type: 'image/jpeg' });
  if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      // Closing the share sheet isn't a failure.
      if ((e as Error)?.name === 'AbortError') return 'shared';
    }
  }
  download(name, file);
  return 'saved';
}

/** Save a binary file (a zip) in the browser. */
export async function saveBytesFile(name: string, bytes: Uint8Array, mime: string): Promise<void> {
  download(name, new Blob([bytes as BlobPart], { type: mime }));
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // After the click has started the download.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
