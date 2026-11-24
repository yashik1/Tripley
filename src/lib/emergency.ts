/**
 * Local emergency numbers for a trip's destination, from Wikidata (CC0):
 * the place's country (P17) and that country's "emergency phone number"
 * (P2852), with what each is for when Wikidata says (P366, "has use").
 * Shown with its source and a reminder to check locally; never invented.
 *
 * Only the destination's name is sent. Pure apart from the injected fetch.
 */

const API = 'https://www.wikidata.org/w/api.php';

export type EmergencyNumber = { number: string; uses: string[] };
export type EmergencyInfo = { country: string; countryId: string; numbers: EmergencyNumber[]; source: string; fetchedAt: string };

type Fetch = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

type Claim = { mainsnak?: { datavalue?: { value?: { id?: string } } }; qualifiers?: Record<string, { datavalue?: { value?: { id?: string } } }[]> };
type Entity = { id: string; claims?: Record<string, Claim[]>; labels?: Record<string, { value: string }> };

const url = (params: Record<string, string>) =>
  `${API}?${new URLSearchParams({ format: 'json', origin: '*', ...params }).toString()}`;

async function getJson(fetcher: Fetch, u: string): Promise<Record<string, unknown>> {
  const res = await fetcher(u);
  if (!res.ok) throw new Error('Wikidata didn’t answer.');
  return (await res.json()) as Record<string, unknown>;
}

const itemIds = (claims: Claim[] | undefined) =>
  (claims ?? []).map((c) => c.mainsnak?.datavalue?.value?.id).filter((x): x is string => typeof x === 'string' && /^Q\d+$/.test(x));

/** A phone number label: digits, maybe with spaces or dashes ("112", "000", "1 1 2"). */
const looksLikeNumber = (s: string) => /^[0-9][0-9 -]{1,9}$/.test(s.trim());

/**
 * The emergency numbers for "Lisbon, Portugal" (the first part is looked up;
 * a country's own name works too). Null when Wikidata has nothing.
 */
export async function emergencyNumbers(destination: string, fetcher: Fetch, now = new Date()): Promise<EmergencyInfo | null> {
  const place = destination.split(',')[0].trim();
  if (!place) return null;
  const search = await getJson(fetcher, url({ action: 'wbsearchentities', search: place.slice(0, 80), language: 'en', type: 'item', limit: '1' }));
  const hit = (search.search as { id?: string }[] | undefined)?.[0]?.id;
  if (!hit || !/^Q\d+$/.test(hit)) return null;

  const placeData = await getJson(fetcher, url({ action: 'wbgetentities', ids: hit, props: 'claims|labels', languages: 'en' }));
  const placeEntity = (placeData.entities as Record<string, Entity> | undefined)?.[hit];
  // A country has the numbers itself; a city or region points at its country.
  let country: Entity | undefined = placeEntity?.claims?.P2852 ? placeEntity : undefined;
  if (!country) {
    const countryId = itemIds(placeEntity?.claims?.P17)[0];
    if (!countryId) return null;
    const countryData = await getJson(fetcher, url({ action: 'wbgetentities', ids: countryId, props: 'claims|labels', languages: 'en' }));
    country = (countryData.entities as Record<string, Entity> | undefined)?.[countryId];
  }
  const claims = country?.claims?.P2852 ?? [];
  if (!country || !claims.length) return null;

  const numberIds = itemIds(claims);
  const useIds = claims.flatMap((c) => (c.qualifiers?.P366 ?? []).map((q) => q.datavalue?.value?.id)).filter((x): x is string => typeof x === 'string' && /^Q\d+$/.test(x));
  const ids = [...new Set([...numberIds, ...useIds])].slice(0, 50);
  const labelsData = ids.length ? await getJson(fetcher, url({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels', languages: 'en' })) : { entities: {} };
  const labels = labelsData.entities as Record<string, Entity>;
  const label = (id: string) => labels?.[id]?.labels?.en?.value ?? '';

  const byNumber = new Map<string, Set<string>>();
  for (const c of claims) {
    const id = c.mainsnak?.datavalue?.value?.id;
    const number = id ? label(id).trim() : '';
    if (!looksLikeNumber(number)) continue;
    const uses = byNumber.get(number) ?? new Set<string>();
    for (const q of c.qualifiers?.P366 ?? []) {
      const use = q.datavalue?.value?.id ? label(q.datavalue.value.id) : '';
      if (use) uses.add(use);
    }
    byNumber.set(number, uses);
  }
  if (!byNumber.size) return null;
  return {
    country: country.labels?.en?.value ?? 'this country',
    countryId: country.id,
    numbers: [...byNumber].map(([number, uses]) => ({ number, uses: [...uses] })).sort((a, b) => a.number.localeCompare(b.number)),
    source: `https://www.wikidata.org/wiki/${country.id}`,
    fetchedAt: now.toISOString(),
  };
}

/** "tel:112" for a number label. */
export const telLink = (number: string) => `tel:${number.replace(/[^0-9+]/g, '')}`;
