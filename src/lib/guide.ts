/**
 * "Things to do": what to see, do, eat and drink at a trip's destination, from
 * Wikivoyage (the free travel guide; CC BY-SA, so it's shown with its credit).
 * The app asks Wikivoyage's public API directly: only the destination's name
 * goes out, and nothing is stored on our server. One tap adds a place to the
 * trip's bucket list.
 *
 * Wikivoyage writes places as templates, e.g.
 *   {{see | name=Palácio da Bolsa | lat=41.14 | long=-8.61 | hours=… | content=… }}
 * or {{listing | type=eat | … }}. Big cities keep most of them on district
 * pages ("Lisbon/Baixa"), which are read too when the main page has few.
 */
import { APP_USER_AGENT } from '../brand';
import type { SuggestionCategory } from './types';
import { splitDestination } from './trip-fun';

export const WIKIVOYAGE_API = 'https://en.wikivoyage.org/w/api.php';
export const GUIDE_TYPES = ['see', 'do', 'eat', 'drink', 'buy'] as const;
export type GuideType = (typeof GUIDE_TYPES)[number];

export const GUIDE_TYPE_INFO: Record<GuideType, { label: string; category: SuggestionCategory }> = {
  see: { label: 'See', category: 'sight' },
  do: { label: 'Do', category: 'experience' },
  eat: { label: 'Eat', category: 'food' },
  drink: { label: 'Drink', category: 'nightlife' },
  buy: { label: 'Shop', category: 'shopping' },
};

export type GuideItem = {
  /** Stable within a guide: type and name. */
  id: string;
  type: GuideType;
  name: string;
  /** Another name ("Stock Exchange Palace"). */
  alt: string | null;
  description: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  url: string | null;
  hours: string | null;
  price: string | null;
};

export type Guide = {
  /** The Wikivoyage article's title, e.g. "Lisbon". */
  title: string;
  /** The article, for the credit link. */
  url: string;
  items: GuideItem[];
};

const LISTING_NAMES = new Set(['see', 'do', 'eat', 'drink', 'buy', 'sleep', 'listing']);
const SECTION_TYPES: Record<string, GuideType> = { see: 'see', do: 'do', eat: 'eat', drink: 'drink', buy: 'buy' };

/** The templates in wikitext, with their text inside the braces and where they start. */
function templates(text: string): { inner: string; at: number }[] {
  const out: { inner: string; at: number }[] = [];
  let i = 0;
  while ((i = text.indexOf('{{', i)) !== -1) {
    let depth = 0;
    let j = i;
    for (; j < text.length - 1; j += 1) {
      if (text[j] === '{' && text[j + 1] === '{') {
        depth += 1;
        j += 1;
      } else if (text[j] === '}' && text[j + 1] === '}') {
        depth -= 1;
        j += 1;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) break;
    out.push({ inner: text.slice(i + 2, j - 1), at: i });
    i = j + 1;
  }
  return out;
}

/** Splits a template's inside at its own "|" (not those inside [[links]] or {{nested}} templates). */
function splitParams(inner: string): string[] {
  const parts: string[] = [];
  let depthBraces = 0;
  let depthLinks = 0;
  let current = '';
  for (let i = 0; i < inner.length; i += 1) {
    const two = inner.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      if (two === '{{') depthBraces += 1;
      else depthLinks += 1;
      current += two;
      i += 1;
    } else if (two === '}}' || two === ']]') {
      if (two === '}}') depthBraces = Math.max(0, depthBraces - 1);
      else depthLinks = Math.max(0, depthLinks - 1);
      current += two;
      i += 1;
    } else if (inner[i] === '|' && depthBraces === 0 && depthLinks === 0) {
      parts.push(current);
      current = '';
    } else {
      current += inner[i];
    }
  }
  parts.push(current);
  return parts;
}

/** Plain text from wiki markup: links, bold and italics, nested templates, references and HTML go. */
export function plainText(wiki: string, max = 280): string {
  let s = wiki
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[\s\S]*?<\/ref>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  // Nested templates: drop them (innermost first).
  for (let k = 0; k < 5 && /\{\{[^{}]*\}\}/.test(s); k += 1) s = s.replace(/\{\{[^{}]*\}\}/g, '');
  s = s
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, '$1')
    .replace(/\[https?:\/\/[^\]]+\]/g, '')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

const number = (v: string | undefined, min: number, max: number) => {
  const n = Number((v ?? '').trim());
  return v && v.trim() && Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const text = (v: string | undefined, max = 120) => {
  const t = plainText(v ?? '', max);
  return t ? t : null;
};

/** The places listed in one page's wikitext (sleep listings, i.e. hotels, are left out). */
export function parseListings(wikitext: string): GuideItem[] {
  // Which section each position is in ("== Eat ==" makes untyped listings below it "eat").
  const sections = [...wikitext.matchAll(/^==\s*([^=\n]+?)\s*==\s*$/gm)].map((m) => ({ at: m.index ?? 0, name: m[1].trim().toLowerCase() }));
  const sectionAt = (at: number) => {
    let name = '';
    for (const s of sections) if (s.at <= at) name = s.name;
    return name;
  };
  const items: GuideItem[] = [];
  const seen = new Set<string>();
  for (const t of templates(wikitext)) {
    const [head, ...rest] = splitParams(t.inner);
    const kind = head.trim().toLowerCase();
    if (!LISTING_NAMES.has(kind)) continue;
    const params: Record<string, string> = {};
    for (const p of rest) {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
    }
    const typeName = kind === 'listing' ? (params.type || sectionAt(t.at)).trim().toLowerCase() : kind;
    const type = SECTION_TYPES[typeName];
    if (!type) continue;
    const name = text(params.name, 120);
    if (!name) continue;
    const id = `${type}:${name.toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const lat = number(params.lat, -90, 90);
    const lng = number(params.long ?? params.lon, -180, 180);
    const url = /^https?:\/\/\S+$/.test(params.url ?? '') ? params.url : null;
    items.push({
      id,
      type,
      name,
      alt: text(params.alt, 120),
      description: text(params.content, 280),
      address: text(params.address, 200),
      lat: lat !== null && lng !== null ? lat : null,
      lng: lat !== null && lng !== null ? lng : null,
      url,
      hours: text(params.hours, 120),
      price: text(params.price, 120),
    });
  }
  return items;
}

/** District pages linked from a city's article ("Lisbon/Baixa"), without anchors, at most `max`. */
export function districtTitles(wikitext: string, title: string, max = 3): string[] {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = [...wikitext.matchAll(new RegExp(`\\[\\[(${escaped}/[^|\\]#]+)`, 'g'))].map((m) => m[1].trim());
  return [...new Set(found)].slice(0, max);
}

/** The article's address on Wikivoyage. */
export function articleUrl(title: string): string {
  return `https://en.wikivoyage.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/')}`;
}

/** Which Wikivoyage article to look up for a destination ("Lisbon, Portugal" → "Lisbon"). */
export function guideTitle(destination: string | null | undefined): string | null {
  const place = destination ? splitDestination(destination).place.trim() : '';
  return place ? place.slice(0, 100) : null;
}

type Page = { title: string; missing?: boolean; revisions?: { slots?: { main?: { content?: string } } }[] };

async function pages(titles: string[], fetchImpl: typeof fetch, signal?: AbortSignal): Promise<Page[]> {
  const qs = new URLSearchParams({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    origin: '*',
    titles: titles.join('|'),
  });
  const res = await fetchImpl(`${WIKIVOYAGE_API}?${qs.toString()}`, { headers: { Accept: 'application/json', 'Api-User-Agent': APP_USER_AGENT }, signal });
  if (!res.ok) throw new Error(`Wikivoyage answered ${res.status}`);
  const body = (await res.json()) as { query?: { pages?: Page[] } };
  return body.query?.pages ?? [];
}

const content = (p: Page | undefined) => p?.revisions?.[0]?.slots?.main?.content ?? '';

/**
 * The guide for a destination: its article's places, plus up to 3 district
 * pages when the article itself lists few. Null when Wikivoyage has no
 * article by that name (or it lists nothing to see, do, eat or drink).
 */
export async function fetchGuide(destination: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<Guide | null> {
  const title = guideTitle(destination);
  if (!title) return null;
  const [main] = await pages([title], fetchImpl, signal);
  if (!main || main.missing || !content(main)) return null;
  const items = parseListings(content(main));
  if (items.length < 25) {
    const districts = districtTitles(content(main), main.title);
    if (districts.length) {
      const more = await pages(districts, fetchImpl, signal).catch(() => [] as Page[]);
      const ids = new Set(items.map((i) => i.id));
      for (const p of more) {
        for (const item of parseListings(content(p))) {
          if (ids.has(item.id)) continue;
          ids.add(item.id);
          items.push(item);
        }
      }
    }
  }
  if (!items.length) return null;
  return { title: main.title, url: articleUrl(main.title), items };
}

/** The bucket-list idea for a guide place (its notes say where it came from). */
export function guideIdea(item: GuideItem): { category: SuggestionCategory; name: string; description: string | null; address: string | null; lat: number | null; lng: number | null } {
  const details = [item.description, item.hours ? `Hours: ${item.hours}` : null, item.price ? `Price: ${item.price}` : null].filter(Boolean).join('\n');
  return {
    category: GUIDE_TYPE_INFO[item.type].category,
    name: item.name.slice(0, 120),
    description: details ? `${details}\n(From Wikivoyage)`.slice(0, 1000) : 'From Wikivoyage',
    address: item.address?.slice(0, 300) ?? null,
    lat: item.lat,
    lng: item.lng,
  };
}
