/**
 * The public page for a trip's link (/s/<code>): plain HTML made on the
 * server, so link previews (WhatsApp, X, Facebook, iMessage…) get the
 * trip's own title and card image. Shows only what the link's maker chose
 * (see the shared_trip() database function); kept out of search engines.
 * No scripts: the site's security policy allows inline styles only.
 */
const brand = require('../brand.json');
const { dateRange, summaryLine } = require('./share-card.cjs');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Only http(s) links reach an href or src. */
const safeUrl = (u) => (/^https?:\/\/[^\s"'<>]+$/.test(String(u ?? '')) ? String(u) : null);

const STYLE = `
:root{color-scheme:light dark;--bg:#F7F5F0;--card:#FFFFFF;--ink:#172B3A;--muted:#5B6B78;--line:#E4E0D8;--teal:#117C78;--coral:#B4422F}
@media (prefers-color-scheme:dark){:root{--bg:#08121A;--card:#162A33;--ink:#F3F8F8;--muted:#B4C5CB;--line:#2E4A55;--teal:#35D8C4;--coral:#FFB1A3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:16px 16px 48px}
.hero{position:relative;border-radius:20px;overflow:hidden;min-height:280px;display:flex;align-items:flex-end;background:linear-gradient(135deg,#117C78,#172B3A);color:#fff}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(23,43,58,.1),rgba(23,43,58,.85))}
.hero .text{position:relative;padding:24px}
h1{margin:0;font-size:clamp(28px,6vw,40px);line-height:1.15}
.dest{margin:6px 0 0;opacity:.92}.summary{margin:4px 0 0;color:#FFB3A6;font-weight:600}
h2{font-size:20px;margin:32px 0 12px}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.photos img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px;background:var(--line)}
.day{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin:0 0 8px}
.day h3{margin:0 0 4px;font-size:15px;color:var(--teal)}.day ul{margin:0;padding-left:20px}
.credit{font-size:13px;color:var(--muted);margin-top:24px}.credit a{color:inherit}
footer{margin-top:32px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:14px}
footer a.cta{display:inline-block;margin-top:8px;background:var(--teal);color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:999px}
`;

function dayTitle(d) {
  const date = d.date ? dateRange(d.date, d.date) : null;
  return date ? `Day ${d.day} · ${date}` : `Day ${d.day}`;
}

/** The page's title and description, as link previews show them. */
function previewText(trip) {
  const title = trip.destination ? `${trip.name} · ${trip.destination}` : trip.name;
  const description = [summaryLine(trip), `Planned together on ${brand.name}.`].filter(Boolean).join(' · ');
  return { title, description };
}

/** The page for a live link. `origin` is this site's address (https://…). */
function renderSharePage(trip, origin) {
  const { title, description } = previewText(trip);
  const url = `${origin}/s/${trip.code}`;
  const card = `${origin}/s/${trip.code}/card.jpg?format=og`;
  const hero = safeUrl(trip.photos && trip.photos[0]) || safeUrl(trip.place_photo && trip.place_photo.url);
  const summary = summaryLine(trip);
  const photos = (trip.photos || []).map(safeUrl).filter(Boolean);
  const plan = Array.isArray(trip.plan) ? trip.plan.filter((d) => d && Array.isArray(d.stops) && d.stops.length) : [];
  const creditPage = trip.place_photo && safeUrl(trip.place_photo.page);
  const showCredit = trip.place_photo && hero === safeUrl(trip.place_photo.url);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(brand.name)}</title>
<meta name="robots" content="noindex, nofollow">
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(brand.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(card)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(card)}">
<link rel="icon" href="/favicon.ico">
<style>${STYLE}</style>
</head>
<body>
<main>
<section class="hero" data-testid="share-hero">
${hero ? `<img src="${esc(hero)}" alt="">` : ''}<div class="shade"></div>
<div class="text">
<h1>${esc(trip.name)}</h1>
${trip.destination ? `<p class="dest">${esc(trip.destination)}</p>` : ''}
${summary ? `<p class="summary">${esc(summary)}</p>` : ''}
</div>
</section>
${photos.length ? `<h2>Photos</h2>\n<div class="photos" data-testid="share-photos">${photos.map((p) => `<img src="${esc(p)}" alt="" loading="lazy">`).join('')}</div>` : ''}
${
  plan.length
    ? `<h2>The plan</h2>\n<div data-testid="share-plan">${plan
        .map((d) => `<div class="day"><h3>${esc(dayTitle(d))}</h3><ul>${d.stops.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>`)
        .join('\n')}</div>`
    : ''
}
${
  showCredit && trip.place_photo.credit
    ? `<p class="credit">Photo of ${esc(trip.destination || 'the destination')}: ${esc(trip.place_photo.credit)}${creditPage ? `, <a href="${esc(creditPage)}" rel="noopener">Wikimedia Commons</a>` : ''}</p>`
    : ''
}
<footer>
<div>Shared from a trip on ${esc(brand.name)}. ${esc(brand.name)} keeps the rest of the trip private to the people on it.</div>
<a class="cta" href="/">Plan your own trip with ${esc(brand.name)}</a>
</footer>
</main>
</body>
</html>
`;
}

/** The page for an unknown or turned-off link. */
function renderShareMissing() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Link not available · ${esc(brand.name)}</title>
<meta name="robots" content="noindex, nofollow">
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>This link isn’t available</h1>
<p>Whoever shared it may have turned it off, or the address isn’t complete.</p>
<footer><a class="cta" href="/">Plan a trip with ${esc(brand.name)}</a></footer>
</main>
</body>
</html>
`;
}

module.exports = { renderSharePage, renderShareMissing, previewText };
