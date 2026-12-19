import { describe, expect, it } from 'vitest';
import { lookupPostcode } from '../postcodes';
import { friendlyError } from '../client';

// Synthetic postcode only; no network calls.
const PC = 'ZZ1 1ZZ';
const json = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('lookupPostcode', () => {
  it('returns the council for a known postcode', async () => {
    const r = await lookupPostcode(PC, json(200, {
      status: 200,
      result: { postcode: PC, admin_district: 'Test Council', codes: { admin_district: 'E00000001' } },
    }));
    expect(r).toEqual({ status: 'found', match: { gss_code: 'E00000001', council_name: 'Test Council', postcode: PC } });
  });

  it('says not found only when postcodes.io says so', async () => {
    expect(await lookupPostcode(PC, json(404, { status: 404, error: 'Postcode not found' })))
      .toEqual({ status: 'not_found' });
  });

  it('treats outages, timeouts and bad bodies as unavailable, not a wrong postcode', async () => {
    expect(await lookupPostcode(PC, json(503, {}))).toEqual({ status: 'unavailable' });
    expect(await lookupPostcode(PC, json(429, {}))).toEqual({ status: 'unavailable' });
    const throws = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
    expect(await lookupPostcode(PC, throws)).toEqual({ status: 'unavailable' });
    const notJson = (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch;
    expect(await lookupPostcode(PC, notJson)).toEqual({ status: 'unavailable' });
  });

  it('has a friendly message for the unavailable case', () => {
    expect(friendlyError('postcode_lookup_unavailable').title).toMatch(/couldn’t check/);
  });
});

describe('Causeway postcode suggestions',()=>{
  const district=async(lsoa11:unknown,quality=1,code='N09000004',postcode=PC)=>{
    const result=await lookupPostcode(PC.toLowerCase().replace(' ',''),json(200,{
      status:200,result:{postcode,quality,admin_district:'Test',codes:{admin_district:code,lsoa11}},
    }));
    return result.status==='found'?result.match.causewayDistrict:undefined;
  };
  it.each([['95JJ07W1','Coleraine'],['95EE13W1','Ballymoney'],['95RR13W1','Limavady'],['95UU99C6','Moyle']])(
    'recognises former districts from 2011 geography %s',async(code,name)=>{
      expect(await district(code)).toBe(name);
    });
  it('does not guess from a postcode, another authority, low quality match or malformed code',async()=>{
    for(const value of [undefined,null,95,'95JJ','95UU99C6x','N21000362','95AA99C6'])
      expect(await district(value)).toBeUndefined();
    expect(await district('95JJ07W1',5)).toBeUndefined();
    expect(await district('95JJ07W1',1,'N09000001')).toBeUndefined();
    expect(await district('95JJ07W1',1,'N09000004','ZZ1 2ZZ')).toBeUndefined();
  });
});
