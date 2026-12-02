/**
 * The card image for a trip's public link (/s/<code>/card.jpg): the trip's
 * name, destination and dates (or how many days and stops) over a photo, for
 * link previews (og, 1200×630), Instagram and TikTok stories (story,
 * 1080×1920) and posts (square, 1080×1080).
 *
 * The photo is the first one its maker chose, else the trip's credited
 * Wikimedia photo of the destination, else the trip theme's colours. Photos
 * are fetched only from Wikimedia's upload server and our own storage, then
 * embedded; the SVG is drawn with resvg and the bundled Inter font, then
 * saved as a JPEG (small enough for WhatsApp previews).
 */
const path = require('path');

const brand = require('../brand.json');

const FORMATS = {
  og: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

// The trip themes' colours (src/lib/trip-themes.ts, src/lib/palettes.ts).
const THEME_COLOURS = {
  beach: ['#1D5FBF', '#3B82F6'],
  ski: ['#2F3E9E', '#5C6BC0'],
  city: ['#6A4BC4', '#8B6FE0'],
  road_trip: ['#B9420E', '#F97316'],
  camping: ['#2E7533', '#43A047'],
  celebration: ['#B0245F', '#EC4899'],
};
const TEAL = '#117C78';
const CORAL = '#FF806E';
const INK = '#172B3A';

const FONT_DIR = path.dirname(require.resolve('@expo-google-fonts/inter/package.json'));
const FONT_FILES = [
  path.join(FONT_DIR, '400Regular/Inter_400Regular.ttf'),
  path.join(FONT_DIR, '600SemiBold/Inter_600SemiBold.ttf'),
  path.join(FONT_DIR, '700Bold/Inter_700Bold.ttf'),
];

const escapeXml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

/**
 * Splits text into at most `maxLines` lines that fit `width` pixels, by an
 * estimate of Inter's average glyph width; the last line ends in "…" if cut.
 */
function wrapText(text, width, fontSize, maxLines, glyph = 0.56) {
  const perLine = Math.max(4, Math.floor(width / (fontSize * glyph)));
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const raw of words) {
    // A single word longer than a line is cut into pieces.
    let word = raw;
    while (word.length > perLine) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, perLine));
      word = word.slice(perLine);
    }
    const next = line ? `${line} ${word}` : word;
    if (next.length <= perLine) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    const last = kept[maxLines - 1];
    kept[maxLines - 1] = `${last.length >= perLine ? last.slice(0, perLine - 1).trimEnd() : last}…`;
    return kept;
  }
  return lines;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function parts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
}
/** "10–14 Dec 2026", "28 Dec 2026 – 3 Jan 2027", or "10 Dec 2026". */
function dateRange(start, end) {
  const a = parts(start);
  const b = parts(end);
  if (!a) return null;
  const one = (p) => `${p.d} ${MONTHS[p.m]} ${p.y}`;
  if (!b || (a.y === b.y && a.m === b.m && a.d === b.d)) return one(a);
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS[a.m]} ${a.y}`;
  if (a.y === b.y) return `${a.d} ${MONTHS[a.m]} – ${b.d} ${MONTHS[b.m]} ${a.y}`;
  return `${one(a)} – ${one(b)}`;
}

/** The short line under the name: dates if shared, else days and stops. */
function summaryLine(trip) {
  const dates = dateRange(trip.starts_on, trip.ends_on);
  const bits = [];
  if (dates) bits.push(dates);
  else if (trip.days) bits.push(`${trip.days} ${trip.days === 1 ? 'day' : 'days'}`);
  if (trip.stops) bits.push(`${trip.stops} ${trip.stops === 1 ? 'stop' : 'stops'}`);
  return bits.join(' · ');
}

/**
 * The card as SVG. `image` is the embedded background ({ href: data URI }) or
 * null for the theme's colours; `credit` is shown when the photo needs one.
 */
function cardSvg(trip, format, image = null, credit = null) {
  const { width: W, height: H } = FORMATS[format] || FORMATS.og;
  const story = format === 'story';
  const pad = Math.round(W * (story ? 0.08 : 0.06));
  const [c1, c2] = THEME_COLOURS[trip.theme] || [TEAL, '#18A999'];
  const nameSize = Math.round(W * (format === 'og' ? 0.064 : story ? 0.1 : 0.085));
  const subSize = Math.round(nameSize * 0.46);
  const textWidth = W - pad * 2;
  // The wide preview has room for two lines under the brand mark.
  const nameLines = wrapText(trip.name, textWidth, nameSize, story ? 4 : format === 'og' ? 2 : 3, 0.6);
  const dest = trip.destination ? wrapText(trip.destination, textWidth, subSize, 1)[0] : null;
  const summary = summaryLine(trip);

  // Text sits at the bottom, above the footer, over a dark fade.
  const footerY = H - pad;
  let y = footerY - Math.round(subSize * 2.4);
  const blocks = [];
  if (summary) {
    blocks.unshift(`<text x="${pad}" y="${y}" font-family="Inter" font-weight="600" font-size="${subSize}" fill="${CORAL}">${escapeXml(summary)}</text>`);
    y -= Math.round(subSize * 1.5);
  }
  if (dest) {
    blocks.unshift(`<text x="${pad}" y="${y}" font-family="Inter" font-weight="400" font-size="${subSize}" fill="#FFFFFF" fill-opacity="0.92">${escapeXml(dest)}</text>`);
    y -= Math.round(subSize * 1.7);
  }
  const nameTop = y - (nameLines.length - 1) * Math.round(nameSize * 1.12);
  const name = nameLines
    .map((l, i) => `<tspan x="${pad}" y="${nameTop + i * Math.round(nameSize * 1.12)}">${escapeXml(l)}</tspan>`)
    .join('');
  blocks.unshift(`<text font-family="Inter" font-weight="700" font-size="${nameSize}" fill="#FFFFFF">${name}</text>`);

  const markSize = Math.round(subSize * 0.95);
  const creditText = credit ? wrapText(credit, W - pad * 2, Math.round(subSize * 0.5), 1, 0.52)[0] : null;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    '<defs>',
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${INK}"/></linearGradient>`,
    // Darker at the top (the credit) and the bottom (the text), so both read over a bright photo.
    `<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${INK}" stop-opacity="0.35"/><stop offset="0.25" stop-color="${INK}" stop-opacity="0.1"/><stop offset="0.5" stop-color="${INK}" stop-opacity="0.45"/><stop offset="1" stop-color="${INK}" stop-opacity="0.92"/></linearGradient>`,
    '</defs>',
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>`,
    image
      ? `<image href="${escapeXml(image.href)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
      : `<circle cx="${W * 0.85}" cy="${H * 0.18}" r="${W * 0.28}" fill="${c2}" fill-opacity="0.35"/><circle cx="${W * 0.1}" cy="${H * 0.45}" r="${W * 0.16}" fill="${CORAL}" fill-opacity="0.18"/>`,
    `<rect width="${W}" height="${H}" fill="url(#fade)"/>`,
    // The brand mark, top left.
    `<rect x="${pad}" y="${pad}" width="${Math.round(markSize * 5.6)}" height="${Math.round(markSize * 1.9)}" rx="${Math.round(markSize * 0.95)}" fill="#FFFFFF" fill-opacity="0.92"/>`,
    `<circle cx="${pad + Math.round(markSize * 0.95)}" cy="${pad + Math.round(markSize * 0.95)}" r="${Math.round(markSize * 0.42)}" fill="${TEAL}"/>`,
    `<text x="${pad + Math.round(markSize * 1.65)}" y="${pad + Math.round(markSize * 1.3)}" font-family="Inter" font-weight="700" font-size="${markSize}" fill="${INK}">${escapeXml(brand.name)}</text>`,
    ...blocks,
    `<text x="${pad}" y="${footerY}" font-family="Inter" font-weight="400" font-size="${Math.round(subSize * 0.62)}" fill="#FFFFFF" fill-opacity="0.8">Planned together on ${escapeXml(brand.name)} · ${escapeXml(brand.domain)}</text>`,
    creditText
      ? `<text x="${W - pad}" y="${pad + Math.round(markSize * 1.3)}" text-anchor="end" font-family="Inter" font-weight="400" font-size="${Math.round(subSize * 0.5)}" fill="#FFFFFF" fill-opacity="0.85">${escapeXml(creditText)}</text>`
      : '',
    '</svg>',
  ].join('');
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png' };

/** Fetches a photo for the card from an allowed host only, as a data URI (null if it can't be used). */
async function fetchImage(url, allowedOrigins, fetchImpl = fetch) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!allowedOrigins.includes(u.origin)) return null;
  try {
    const res = await fetchImpl(u.href, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!res.ok) return null;
    const type = IMAGE_TYPES[String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    if (!type) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return null;
    return { href: `data:${type};base64,${bytes.toString('base64')}` };
  } catch {
    return null;
  }
}

/** One of the link's own photos as a data URI (JPEG or PNG only; null if it can't be used). */
async function loadedImage(loadPhoto, n) {
  try {
    const photo = await loadPhoto(n);
    const type = photo && photo.status === 200 ? IMAGE_TYPES[photo.type] : null;
    if (!type || !photo.bytes.length || photo.bytes.length > MAX_IMAGE_BYTES) return null;
    return { href: `data:${type};base64,${Buffer.from(photo.bytes).toString('base64')}` };
  } catch {
    return null;
  }
}

/**
 * The background: the first usable chosen photo (read through `loadPhoto`, which
 * checks the link is live), else the credited destination photo, else none.
 */
async function pickImage(trip, loadPhoto, fetchImpl = fetch) {
  const count = Number.isInteger(trip.photos) ? trip.photos : 0;
  for (let n = 0; loadPhoto && n < Math.min(count, 2); n++) {
    const image = await loadedImage(loadPhoto, n);
    if (image) return { image, credit: null };
  }
  if (trip.place_photo && trip.place_photo.url) {
    const image = await fetchImage(trip.place_photo.url, ['https://upload.wikimedia.org'], fetchImpl);
    if (image) return { image, credit: trip.place_photo.credit ? `${trip.place_photo.credit} · Wikimedia Commons` : 'Wikimedia Commons' };
  }
  return { image: null, credit: null };
}

/** The card as a JPEG. */
async function renderCard(trip, format, { loadPhoto = null, fetchImpl = fetch } = {}) {
  const { Resvg } = require('@resvg/resvg-js');
  const jpeg = require('jpeg-js');
  const { image, credit } = await pickImage(trip, loadPhoto, fetchImpl);
  const svg = cardSvg(trip, FORMATS[format] ? format : 'og', image, credit);
  const rendered = new Resvg(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render();
  return jpeg.encode({ data: rendered.pixels, width: rendered.width, height: rendered.height }, 84).data;
}

module.exports = { FORMATS, cardSvg, renderCard, wrapText, dateRange, summaryLine, fetchImage, escapeXml };
