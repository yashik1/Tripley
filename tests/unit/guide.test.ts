import { describe, expect, it, vi } from 'vitest';

import { articleUrl, districtTitles, fetchGuide, guideIdea, guideTitle, parseListings, plainText } from '../../src/lib/guide';

// Shaped like real Wikivoyage articles (Porto, a Lisbon district).
const PORTO = `Intro with a [[Lisbon]] link.
==See==
* {{see
| name=Palácio da Bolsa | alt=Stock Exchange Palace | url=https://palaciodabolsa.com/ | email=
| address=Rua Ferreira Borges, 4050-253 | lat=41.141369 | long=-8.615686 | directions=
| phone= | tollfree=
| hours=Daily 09:00-18:30 | price=€12 adults, €7.5 concessions
| wikidata=Q1371109
| lastedit=2024-02-12
| content=It was built in the 19th century on the grounds of the destroyed old cloisters of the adjacent [[São Francisco]] church. It also contains the most impressive ''Arab room'' in the country. There is also a [http://viniportugal.pt/en/OgivalRooms Port wine tasting room].
}}
==Eat==
* {{listing | type= | name=Café Majestic | lat=41.1474 | long=-8.6066 | content=Belle Époque café {{km|2}} from the river.<ref>A note</ref>}}
* {{eat | name=Café Majestic | content=The same place twice }}
==Drink==
* {{drink | name=Vinologia | lat=91 | long=-8.6 | content=Port wine bar. }}
==Sleep==
* {{sleep | name=Hotel Infante Sagres | content=Grand hotel. }}
* {{listing | type=see | name=Torre dos Clérigos }}
* {{do | name= | content=No name, so left out }}
`;

describe('reading Wikivoyage listings', () => {
  const items = parseListings(PORTO);

  it('see, do, eat, drink and buy; hotels and nameless ones left out; no duplicates', () => {
    expect(items.map((i) => `${i.type}:${i.name}`)).toEqual(['see:Palácio da Bolsa', 'eat:Café Majestic', 'drink:Vinologia', 'see:Torre dos Clérigos']);
  });

  it('all the details, as plain text', () => {
    expect(items[0]).toEqual({
      id: 'see:palácio da bolsa',
      type: 'see',
      name: 'Palácio da Bolsa',
      alt: 'Stock Exchange Palace',
      description:
        'It was built in the 19th century on the grounds of the destroyed old cloisters of the adjacent São Francisco church. It also contains the most impressive Arab room in the country. There is also a Port wine tasting room.',
      address: 'Rua Ferreira Borges, 4050-253',
      lat: 41.141369,
      lng: -8.615686,
      url: 'https://palaciodabolsa.com/',
      hours: 'Daily 09:00-18:30',
      price: '€12 adults, €7.5 concessions',
    });
  });

  it('an untyped {{listing}} takes its section; nested templates and references go; a bad map point is dropped', () => {
    expect(items[1]).toMatchObject({ type: 'eat', description: 'Belle Époque café from the river.', lat: 41.1474, lng: -8.6066 });
    expect(items[2]).toMatchObject({ name: 'Vinologia', lat: null, lng: null });
  });

  it('long descriptions are cut at a word', () => {
    const long = plainText(`${'word '.repeat(100)}end`, 50);
    expect(long.length).toBeLessThanOrEqual(51);
    expect(long.endsWith('…')).toBe(true);
    expect(long).not.toMatch(/wor…$/);
  });
});

describe('finding the article', () => {
  it('the place from the destination; district pages without anchors, at most three', () => {
    expect(guideTitle('Lisbon, Portugal')).toBe('Lisbon');
    expect(guideTitle('')).toBeNull();
    const main = '{{Regionlist | region1name=[[Lisbon/Baixa|Baixa]] }} see [[Lisbon/Alfama#Q432290|the castle]], [[Lisbon/Baixa]], [[Lisbon/Belém]], [[Lisbon/North]] and [[Porto]]';
    expect(districtTitles(main, 'Lisbon')).toEqual(['Lisbon/Baixa', 'Lisbon/Alfama', 'Lisbon/Belém']);
    expect(articleUrl('Lisbon/Bairro Alto')).toBe('https://en.wikivoyage.org/wiki/Lisbon/Bairro_Alto');
  });

  it('few places on the main page: its districts are read too; nothing found: no guide', async () => {
    const page = (title: string, content: string) => ({ title, revisions: [{ slots: { main: { content } } }] });
    const fetchImpl = vi.fn(async (url: string) => {
      const titles = new URL(url).searchParams.get('titles');
      const body =
        titles === 'Lisbon'
          ? { query: { pages: [page('Lisbon', '==See==\n{{see | name=Castelo de São Jorge }}\nDistricts: [[Lisbon/Baixa]] [[Lisbon/Alfama#Q1]]')] } }
          : titles === 'Lisbon/Baixa|Lisbon/Alfama'
            ? { query: { pages: [page('Lisbon/Baixa', '{{eat | name=Leitaria Camponeza }}'), page('Lisbon/Alfama', '{{see | name=Castelo de São Jorge }}{{drink | name=Tasca do Chico }}')] } }
            : { query: { pages: [{ title: titles, missing: true }] } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const guide = await fetchGuide('Lisbon, Portugal', fetchImpl as unknown as typeof fetch);
    expect(guide?.title).toBe('Lisbon');
    expect(guide?.url).toBe('https://en.wikivoyage.org/wiki/Lisbon');
    expect(guide?.items.map((i) => i.name)).toEqual(['Castelo de São Jorge', 'Leitaria Camponeza', 'Tasca do Chico']);
    const asked = new URL(fetchImpl.mock.calls[0][0]).searchParams;
    expect(asked.get('origin')).toBe('*');
    expect(asked.get('redirects')).toBe('1');
    expect(await fetchGuide('Atlantis', fetchImpl as unknown as typeof fetch)).toBeNull();
  });
});

describe('adding to the bucket list', () => {
  it('the right category, the map point and where it came from', () => {
    const [bolsa, majestic] = parseListings(PORTO);
    expect(guideIdea(bolsa)).toMatchObject({ category: 'sight', name: 'Palácio da Bolsa', address: 'Rua Ferreira Borges, 4050-253', lat: 41.141369, lng: -8.615686 });
    expect(guideIdea(bolsa).description).toContain('Hours: Daily 09:00-18:30');
    expect(guideIdea(bolsa).description?.endsWith('(From Wikivoyage)')).toBe(true);
    expect(guideIdea(majestic).category).toBe('food');
  });
});
