import {afterEach,expect,it,vi} from 'vitest';
import {bedfordAdapter,bedfordDates} from '../adapters/bedford';

afterEach(()=>vi.unstubAllGlobals());

it('uses only an offered Bedford property and the current widget URL',async()=>{
  const property={addressLine1:'1 Example Road',postcode:'ZZ11ZZ',uprn:'900000001'};
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith('/bypostcode')){
      return Response.json({isValid:true,data:[property,property,{...property,postcode:'ZZ1 2ZZ',uprn:'900000002'}]});
    }
    expect(url.pathname).toBe('/api/bincollections/residential/getbyuprn/900000001');
    return Response.json({BinCollections:[]});
  });
  vi.stubGlobal('fetch',fetcher);
  const choices=await bedfordAdapter.lookupAddresses('ZZ1 1ZZ');
  expect(choices).toHaveLength(1);
  await bedfordAdapter.getCollections({...choices[0],uprn:'900000002'});
  expect(fetcher).toHaveBeenCalledTimes(2);
  await bedfordAdapter.getCollections(choices[0]);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('keeps published food and refuse together and skips invalid, old and repeated entries',()=>{
  const caddy={BinType:'Caddy bin',JobScheduledStart:'2026-12-24T00:00:00'};
  const dates=bedfordDates({BinCollections:[
    [caddy,{...caddy,BinType:'Black bin'},caddy],
    [{...caddy,JobScheduledStart:'2026-12-11'},{...caddy,JobScheduledStart:'2027-02-30'}],
    [{BinType:'Orange bin',JobScheduledStart:'2026-12-18'}],
  ]},new Date('2026-12-18'));
  expect(dates.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-18','recycling','council'],['2026-12-24','food','council'],['2026-12-24','general','council'],
  ]);
});
