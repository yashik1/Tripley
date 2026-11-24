import { describe, expect, it } from 'vitest';

import { emergencyNumbers, telLink } from '../../src/lib/emergency';

/** A fake Wikidata: Lisbon is in Portugal; Portugal's emergency number is 112 (and 117 for forest fires). */
function wikidata(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const data: Record<string, unknown> = {
    search: { search: [{ id: 'Q597' }] },
    Q597: { entities: { Q597: { id: 'Q597', claims: { P17: [{ mainsnak: { datavalue: { value: { id: 'Q45' } } } }] } } } },
    Q45: {
      entities: {
        Q45: {
          id: 'Q45',
          labels: { en: { value: 'Portugal' } },
          claims: {
            P2852: [
              { mainsnak: { datavalue: { value: { id: 'Q1061257' } } }, qualifiers: { P366: [{ datavalue: { value: { id: 'Q2' } } }] } },
              { mainsnak: { datavalue: { value: { id: 'Q999' } } }, qualifiers: { P366: [{ datavalue: { value: { id: 'Q3' } } }] } },
              { mainsnak: { datavalue: { value: { id: 'Q5' } } } },
            ],
          },
        },
      },
    },
    labels: {
      entities: {
        Q1061257: { id: 'Q1061257', labels: { en: { value: '112' } } },
        Q999: { id: 'Q999', labels: { en: { value: '117' } } },
        Q5: { id: 'Q5', labels: { en: { value: 'European emergency number' } } },
        Q2: { id: 'Q2', labels: { en: { value: 'emergency' } } },
        Q3: { id: 'Q3', labels: { en: { value: 'forest fire' } } },
      },
    },
    ...overrides,
  };
  const fetcher = async (u: string) => {
    calls.push(u);
    const p = new URL(u).searchParams;
    expect(new URL(u).origin).toBe('https://www.wikidata.org');
    const body = p.get('action') === 'wbsearchentities' ? data.search : p.get('props') === 'labels' ? data.labels : data[p.get('ids') ?? ''];
    return { ok: body !== undefined, json: async () => body };
  };
  return { fetcher, calls };
}

describe('emergency numbers from Wikidata', () => {
  it('the destination’s country and its numbers, with what each is for', async () => {
    const { fetcher, calls } = wikidata();
    const info = await emergencyNumbers('Lisbon, Portugal', fetcher, new Date('2026-11-24T10:00:00Z'));
    expect(info).toEqual({
      country: 'Portugal',
      countryId: 'Q45',
      numbers: [
        { number: '112', uses: ['emergency'] },
        { number: '117', uses: ['forest fire'] },
      ],
      source: 'https://www.wikidata.org/wiki/Q45',
      fetchedAt: '2026-11-24T10:00:00.000Z',
    });
    // Only the place's name is sent.
    expect(new URL(calls[0]).searchParams.get('search')).toBe('Lisbon');
  });

  it('a label that isn’t a phone number is left out; nothing found is null, never a guess', async () => {
    expect((await emergencyNumbers('Lisbon', wikidata().fetcher))?.numbers.map((n) => n.number)).not.toContain('European emergency number');
    expect(await emergencyNumbers('Nowhere', wikidata({ search: { search: [] } }).fetcher)).toBeNull();
    expect(await emergencyNumbers('Lisbon', wikidata({ Q597: { entities: { Q597: { id: 'Q597', claims: {} } } } }).fetcher)).toBeNull();
    expect(await emergencyNumbers('  ', wikidata().fetcher)).toBeNull();
  });

  it('a country looked up directly', async () => {
    const { fetcher } = wikidata({ search: { search: [{ id: 'Q45' }] } });
    expect((await emergencyNumbers('Portugal', fetcher))?.country).toBe('Portugal');
  });

  it('an error from Wikidata is an error, not an empty answer', async () => {
    await expect(emergencyNumbers('Lisbon', async () => ({ ok: false, json: async () => ({}) }))).rejects.toThrow(/didn’t answer/);
  });

  it('tel: links', () => {
    expect(telLink('112')).toBe('tel:112');
    expect(telLink('1 1 2')).toBe('tel:112');
  });
});
