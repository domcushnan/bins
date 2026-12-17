import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  northAyrshireAdapter,
  formatPostcode,
  parseNorthAyrshireAddresses,
  parseNorthAyrshireCollections,
} from '../adapters/north-ayrshire';
import { southAyrshireAdapter } from '../adapters/south-ayrshire';

// Synthetic fixtures only; no network calls.
const PC = 'ZZ1 1ZZ';

const addressJson = {
  features: [
    { attributes: { UPRN: '000100000002', ADDRESS: '2 Example Street, Testtown, ZZ1 1ZZ' } },
    { attributes: { UPRN: '000100000001', ADDRESS: '1 Example Street, Testtown, ZZ1 1ZZ' } },
    { attributes: { UPRN: '000100000001', ADDRESS: '1 Example Street, Testtown, ZZ1 1ZZ' } },
    { attributes: { UPRN: '', ADDRESS: 'No UPRN' } },
  ],
};

const collectionJson = {
  features: [{
    attributes: {
      GREY_DATE_TEXT: '04/01/2027',
      BLUE_DATE_TEXT: '21/12/2026',
      PURPLE_DATE_TEXT: '28/12/2026',
      BROWN_DATE_TEXT: null,
    },
  }],
};

afterEach(() => vi.unstubAllGlobals());

describe('North Ayrshire', () => {
  it('formats postcodes the way the gazetteer stores them', () => {
    expect(formatPostcode('zz11zz')).toBe('ZZ1 1ZZ');
    expect(formatPostcode(' ZZ10  1ZZ ')).toBe('ZZ10 1ZZ');
    expect(formatPostcode("ZZ1 1ZZ' OR 1=1")).not.toContain("'");
  });

  it('parses gazetteer addresses, strips UPRN padding, dedupes and sorts', () => {
    expect(parseNorthAyrshireAddresses(addressJson, PC)).toEqual([
      { uprn: '100000001', display: '1 Example Street, Testtown, ZZ1 1ZZ', postcode: PC },
      { uprn: '100000002', display: '2 Example Street, Testtown, ZZ1 1ZZ', postcode: PC },
    ]);
    expect(parseNorthAyrshireAddresses({ error: { code: 400 } }, PC)).toEqual([]);
  });

  it('parses the next date per bin, skipping blanks', () => {
    const c = parseNorthAyrshireCollections(collectionJson);
    expect(c.map((x) => [x.date, x.colour, x.bin_type])).toEqual([
      ['2026-12-21', 'blue', 'recycling'],
      ['2026-12-28', 'purple', 'recycling'],
      ['2027-01-04', 'grey', 'general'],
    ]);
    expect(parseNorthAyrshireCollections({ features: [] })).toEqual([]);
  });

  it('queries the gazetteer by postcode and the refuse table by UPRN', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const body = url.includes('CAG_VIEW') ? addressJson : collectionJson;
      return new Response(JSON.stringify(body), { status: 200 });
    }));
    const addresses = await northAyrshireAdapter.lookupAddresses('zz11zz');
    expect(addresses).toHaveLength(2);
    const collections = await northAyrshireAdapter.getCollections(addresses[0]);
    expect(collections).toHaveLength(3);
    const where0 = new URL(urls[0]).searchParams.get('where');
    const where1 = new URL(urls[1]).searchParams.get('where');
    expect(where0).toBe("POSTCODE='ZZ1 1ZZ' AND LOGICAL_STATUS='1'");
    expect(where1).toBe("UPRN='100000001'");
  });
});

describe('South Ayrshire', () => {
  it('returns no placeholder address', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await southAyrshireAdapter.lookupAddresses(PC)).toEqual([]);
  });
});
