import {lookupPostcode} from '../postcodes';
import {afterEach,expect,it,vi} from 'vitest';
import {powysEvents,powysLookup} from '../uk-bin-day';
import {powysPoints} from '../powys-map';

const now=new Date('2026-12-18T08:00Z');
const row=(date:string,label:string)=>({date,type:{label}});
const input={uprn:'12345678',council:'W06000023',dates:[
  row('2026-12-21','General Rubbish / Wheelie bin'),row('2026-12-21','Recycling and Food Waste'),
  row('2026-12-21','Recycling and Food Waste'),row('2026-12-14','Recycling and Food Waste'),
  row('2026-12-32','General Rubbish / Wheelie bin'),
]};
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('splits explicitly combined food and recycling and does not project later dates',()=>{
  const rows=powysEvents(input,input.uprn,now);
  expect(rows.map(e=>e.bin_type)).toEqual(['general','recycling','food']);
  expect(rows.every(e=>e.date==='2026-12-21'&&e.dateSource==='council')).toBe(true);
});
it('rejects other properties, other authorities, unsupported labels and link-only responses',()=>{
  for(const change of [{council:'E06000010'},{uprn:'12345679'},{dates:[row('2026-12-21','unknown')]},{deeplink:{}}])
    expect(powysEvents({...input,...change},input.uprn,now)).toEqual([]);
});
it('offers only distinct nearby Powys locations',()=>{
  const place={postcode:'SY22 6FG',gss_code:'W06000023',council_name:'Powys',latitude:52.775,longitude:-3.07};
  const choices=powysPoints(place);
  expect(choices.length).toBeGreaterThan(0);
  expect(choices.length).toBeLessThanOrEqual(250);
  expect(new Set(choices.map(a=>a.uprn)).size).toBe(choices.length);
  expect(powysPoints({...place,gss_code:'E06000010'})).toEqual([]);
  expect(powysPoints({...place,latitude:undefined})).toEqual([]);
});
it('coalesces requests, rejects stale results and retains the original cache time',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockResolvedValueOnce(Response.json({...input,cached:true,cached_at:'2026-10-01T00:00:00Z'}))
    .mockResolvedValueOnce(Response.json(input));
  vi.stubGlobal('fetch',call);
  const lookup=()=>powysLookup(input.uprn,'ZZ1 1ZZ');
  await expect(lookup()).rejects.toThrow('Stale calendar');
  const [a,b]=await Promise.all([lookup(),lookup()]);
  expect(a?.collections.length).toBe(3);
  vi.advanceTimersByTime(300000);
  expect(await lookup()).toEqual(b);
  expect(call).toHaveBeenCalledTimes(2);
  expect(String(call.mock.calls[1][0])).toBe('https://ukbinday.co.uk/api/v2/W06000023/view/12345678?postcode=ZZ1+1ZZ');
});

it('keeps the coordinates when the live postcode flow resolves Powys',async()=>{
  const lookup=await lookupPostcode('SY226FG',async()=>Response.json({status:200,result:{
    postcode:'SY22 6FG',admin_district:'Powys',codes:{admin_district:'W06000023'},
    latitude:52.728601,longitude:-3.104761,
  }}));
  expect(lookup.status==='found' && powysPoints(lookup.match).length).toBe(250);
});
