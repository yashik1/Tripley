/** Save a text file in the browser: it downloads with the given name. */
export async function saveTextFile(name: string, text: string, mime: string): Promise<void> {
  download(name, new Blob([text], { type: `${mime};charset=utf-8` }));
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
