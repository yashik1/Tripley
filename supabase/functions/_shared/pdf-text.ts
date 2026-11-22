// The text of a PDF, for the Ollama model (it reads text and photos, not PDFs).
// unpdf is a serverless build of Mozilla's PDF.js. A scanned PDF has no text;
// ai.ts then answers "unreadable" and the app suggests a screenshot instead.

import { extractText } from 'unpdf';

export async function pdfText(pdf: Uint8Array): Promise<string> {
  // PDF.js may take over the buffer it's given, so it gets a copy.
  const { text } = await extractText(pdf.slice(), { mergePages: true });
  return text;
}
