// Synthetic tests for the Runnymede, Spelthorne and Tandridge
// adapters. Network calls are faked; postcodes, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LookupBlockedError } from '../parsing';
import {
  parseRunnymedeAddresses,
  parseRunnymedeCollections,
  runnymedeAdapter,
} from '../adapters/runnymede';
import {
  parseSpelthorneAddresses,
  parseSpelthorneSchedule,
  spelthorneAdapter,
} from '../adapters/spelthorne';
import {
  llpgSearchEnvelope,
  parseTandridgeAddresses,
  parseTandridgeRecord,
  tandridgeAdapter,
} from '../adapters/tandridge';

const PC = 'ZZ1 1ZZ';
const NOW = new Date('2026-12-18T09:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fn = vi.fn(async (input: string | URL, init?: RequestInit) => handler(String(input), init));
  vi.stubGlobal('fetch', fn);
  return fn;
}

// ── Runnymede ────────────────────────────────────────────────────────────────

const RN_ADDRESSES = `<div class="widget-bin-collection"><form><select class="form__select" id="address" name="address">
  <option value="100000001"> 1 Example Road, Testtown, ${PC} </option>
  <option value="100000002"> Flat 2 &amp; 3, Example Road, Testtown, ${PC} </option>
</select></form></div>`;

const RN_SCHEDULE = `<div class="widget-bin-collection"><h3>Collection dates</h3><table><thead><tr><th>Service</th><th>Next collection date</th></tr></thead><tbody>
<tr><td><span class="icon"></span> Food caddy </td><td>Tuesday, 22 December 2026</td></tr>
<tr><td><span class="icon"></span> Refuse </td><td>Tuesday, 22 December 2026</td></tr>
<tr><td><span class="icon"></span> Recycling </td><td>Thursday, 31 December 2026</td></tr>
<tr><td><span class="icon"></span> Garden waste </td><td>Monday, 14 December 2026</td></tr>
</tbody></table></div>`;

describe('Runnymede', () => {
  it('parses the address select', () => {
    const out = parseRunnymedeAddresses(RN_ADDRESSES, PC);
    expect(out.map(a => a.uprn)).toEqual(['100000001', '100000002']);
    expect(out[1].display).toBe(`Flat 2 & 3, Example Road, Testtown, ${PC}`);
  });

  it('returns [] when the widget has no address select', () => {
    expect(parseRunnymedeAddresses('<div class="widget-bin-collection"><p>None</p></div>', PC)).toEqual([]);
  });

  it('throws on a page without the widget', () => {
    expect(() => parseRunnymedeAddresses('<html>maintenance</html>', PC)).toThrow();
  });

  it('parses the schedule table and drops past dates', () => {
    const out = parseRunnymedeCollections(RN_SCHEDULE, NOW);
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-22', 'food'],
      ['2026-12-22', 'general'],
      ['2026-12-31', 'recycling'],
    ]);
  });

  it('looks up addresses and collections with GET requests', async () => {
    const fn = stubFetch(url =>
      new Response(url.includes('address=') ? RN_SCHEDULE : RN_ADDRESSES, { status: 200 }));
    const addresses = await runnymedeAdapter.lookupAddresses('zz1 1zz');
    expect(addresses).toHaveLength(2);
    expect(String(fn.mock.calls[0][0])).toContain('postcode=ZZ1+1ZZ');
    const cols = await runnymedeAdapter.getCollections(addresses[0]);
    expect(String(fn.mock.calls[1][0])).toContain('address=100000001');
    expect(cols.length).toBeGreaterThan(0);
  });

  it('rejects when the address lookup is refused', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(runnymedeAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Spelthorne ───────────────────────────────────────────────────────────────

function achieve(rows: unknown) {
  return { integration: { transformed: { rows_data: rows } } };
}

describe('Spelthorne', () => {
  it('parses address rows', () => {
    const out = parseSpelthorneAddresses(
      achieve({ 0: { display: '1 Example Road', value: '100000001' }, 1: { display: 'bad', value: '' } }),
      PC,
    );
    expect(out).toEqual([{ uprn: '100000001', display: '1 Example Road', postcode: PC }]);
  });

  it('turns Prev/Next fields into upcoming collections', () => {
    const out = parseSpelthorneSchedule(
      achieve({
        0: {
          RefPrevCollection: '2026-12-07', RefNextCollection: '2026-12-21',
          RecPrevCollection: '2026-12-14', RecNextCollection: '2026-12-29',
          GwPrevCollection: '', GwNextCollection: '',
          NoRecordMessage: '',
        },
      }),
      NOW,
    );
    expect(out.map(c => [c.date, c.bin_type])).toEqual([
      ['2026-12-21', 'general'],
      ['2026-12-29', 'recycling'],
    ]);
  });

  it('returns [] for an unassigned property', () => {
    expect(parseSpelthorneSchedule(achieve({ 0: { RefNextCollection: '', NoRecordMessage: 'Not assigned' } }), NOW))
      .toEqual([]);
  });

  it('runs the session, token and schedule lookups', async () => {
    const ids: string[] = [];
    stubFetch((url, init) => {
      if (url.includes('/authapi/isauthenticated')) {
        return new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200 });
      }
      const id = new URL(url).searchParams.get('id') ?? '';
      ids.push(id);
      const body = JSON.parse(String(init?.body ?? '{}'));
      const fields = body.formValues?.['Property details'] ?? {};
      if (id === '59b4477d6d84e') {
        expect(fields.postalcode.value).toBe(PC);
        return new Response(JSON.stringify(achieve({ 0: { display: '1 Example Road', value: '100000001' } })));
      }
      if (id === '5f97e6e09fedd') return new Response(JSON.stringify(achieve({ 0: { tokenString: 'tok' } })));
      expect(fields.uprn1.value).toBe('100000001');
      expect(fields.token.value).toBe('tok');
      return new Response(JSON.stringify(achieve({ 0: { RefNextCollection: '2099-01-05' } })));
    });
    const addresses = await spelthorneAdapter.lookupAddresses(PC);
    const cols = await spelthorneAdapter.getCollections(addresses[0]);
    expect(ids).toEqual(['59b4477d6d84e', '5f97e6e09fedd', '66042a164c9a5']);
    expect(cols).toEqual([
      { bin_type: 'general', date: '2099-01-05', colour: 'unknown', frequency: 'unknown', notes: 'Refuse' },
    ]);
  });

  it('rejects when the address lookup is refused', async () => {
    stubFetch(url =>
      url.includes('/authapi/')
        ? new Response(JSON.stringify({ 'auth-session': 'sid123' }), { status: 200 })
        : new Response('Forbidden', { status: 403 }));
    await expect(spelthorneAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});

// ── Tandridge ────────────────────────────────────────────────────────────────

const TD_XML = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope><soap:Body><SearchByAllAddressDetailsResponse><SearchByAllAddressDetailsResult><RecordCount>2</RecordCount><Results>
<LLPGRecord><BS7666Format><UPRN>100000001</UPRN></BS7666Format><TextAddress><AddressLines><Line>1 Example Road</Line><Line>Testtown</Line></AddressLines><PostCode>${PC}</PostCode></TextAddress></LLPGRecord>
<LLPGRecord><BS7666Format><UPRN>100000002</UPRN></BS7666Format><TextAddress><AddressLines><Line>Smith &amp; Sons</Line><Line>Testtown</Line></AddressLines><PostCode>${PC}</PostCode></TextAddress></LLPGRecord>
</Results></SearchByAllAddressDetailsResult></SearchByAllAddressDetailsResponse></soap:Body></soap:Envelope>`;

const TD_RECORD = {
  SuccessFlag: true,
  ErrorCode: 0,
  lstCollections: [
    { Service: 'Domestic Waste Collection Service', Date: '11/12/2026 00:00:00' },
    { Service: 'Food Waste Collection Service', Date: '18/12/2026 00:00:00' },
    { Service: 'Recycling Collection Service', Date: '18/12/2026 00:00:00' },
    { Service: 'Electricals and textiles ', Date: '18/12/2026 00:00:00' },
    { Service: 'Domestic Waste Collection Service', Date: '29/12/2026 00:00:00' },
  ],
};

describe('Tandridge', () => {
  it('builds a postcode search envelope', () => {
    const env = llpgSearchEnvelope(PC);
    expect(env).toContain(`<SearchPostCode>${PC}</SearchPostCode>`);
    expect(env).toContain('SearchByAllAddressDetails');
  });

  it('parses LLPG records', () => {
    const out = parseTandridgeAddresses(TD_XML, PC);
    expect(out).toEqual([
      { uprn: '100000001', display: `1 Example Road, Testtown, ${PC}`, postcode: PC },
      { uprn: '100000002', display: `Smith & Sons, Testtown, ${PC}`, postcode: PC },
    ]);
  });

  it('throws on an unexpected address response', () => {
    expect(() => parseTandridgeAddresses('<html>error</html>', PC)).toThrow();
  });

  it('keeps today and later, mapping services', () => {
    const out = parseTandridgeRecord(TD_RECORD, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.notes])).toEqual([
      ['2026-12-18', 'food', 'Food Waste'],
      ['2026-12-18', 'recycling', 'Recycling'],
      ['2026-12-18', 'other', 'Electricals and textiles'],
      ['2026-12-29', 'general', 'Rubbish'],
    ]);
  });

  it('treats "No results returned" as no collections and other failures as errors', () => {
    expect(parseTandridgeRecord({ SuccessFlag: false, ErrorCode: 6, ErrorDescription: 'No results returned' }, NOW))
      .toEqual([]);
    expect(() => parseTandridgeRecord({ SuccessFlag: false, ErrorCode: 1, ErrorDescription: 'Failure' }, NOW))
      .toThrow();
  });

  it('posts SOAP for addresses and JSON for the record', async () => {
    const fn = stubFetch((url, init) => {
      if (url.includes('LLPGQuery')) {
        expect(String(init?.body)).toContain(`<SearchPostCode>${PC}</SearchPostCode>`);
        return new Response(TD_XML, { status: 200 });
      }
      expect(JSON.parse(String(init?.body))).toEqual({ UPRN: '100000001' });
      return new Response(JSON.stringify(TD_RECORD), { status: 200 });
    });
    const addresses = await tandridgeAdapter.lookupAddresses(PC);
    await tandridgeAdapter.getCollections(addresses[0]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('rejects when the address lookup is refused', async () => {
    stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(tandridgeAdapter.lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });
});
