import {expect,it,vi,beforeEach,afterEach} from 'vitest';
import {NextRequest} from 'next/server';
import {POST as addresses} from '@/app/api/bins/addresses/route';
import {POST as schedule} from '@/app/api/bins/schedule/route';

const state=vi.hoisted(()=>({db:vi.fn(),stored:false,code:'N09000004',postcode:'BT53 6BE'}));
vi.mock('../db',()=>({binsDb:{from:state.db}}));
vi.mock('../stored-only',()=>({storedOnly:()=>state.stored}));
vi.mock('../stored-reader',()=>({readSnapshot:async()=>null}));
vi.mock('../postcodes',()=>({lookupPostcode:async()=>({status:'found',match:{
  postcode:state.postcode,gss_code:state.code,council_name:'Causeway Coast and Glens',causewayDistrict:'Ballymoney',
}})}));
const request=(extra:object={})=>new NextRequest('https://example.org/',{method:'POST',
  body:JSON.stringify({postcode:'bt536be',gss_code:'N09000004',propertyMap:true,
    uprn:'week1/Moyle/Friday',address:'Ignore this',...extra})});
beforeEach(()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T08:00Z'));
  state.stored=false;
  state.code='N09000004';
});
afterEach(()=>{vi.useRealTimers();expect(state.db).not.toHaveBeenCalled();});
it('offers the full set of choices and honours a different district without querying a property cache',async()=>{
  const data=await (await addresses(request())).json();
  expect(data.addresses).toHaveLength(20);
  expect(data.addresses.filter((a:{suggestedDistrict?:true})=>a.suggestedDistrict)).toHaveLength(5);
  const res=await (await schedule(request())).json();
  expect(res.address).toBe('Moyle · Friday');
  expect(res.postcode).toBe('BT53 6BE');
  expect(res.collections[0]).toMatchObject({date:'2026-12-27',colour:'black',dateSource:'holiday'});
  expect(res.collections[0].standardContainers[0].kind).toBe('bin');
});
it('keeps the stored-only lookup ahead of both calendar branches',async()=>{
  state.stored=true;
  expect((await addresses(request())).status).toBe(404);
  expect((await schedule(request())).status).toBe(404);
});
it('refuses an unknown selection, an expired calendar or an unrelated postcode',async()=>{
  expect((await schedule(request({uprn:'week1/Moyle/Sunday'}))).status).toBe(400);
  vi.setSystemTime(new Date('2028-01-01T12:00Z'));
  expect((await schedule(request())).status).toBe(404);
  state.code='N09000001';
  expect((await schedule(request())).status).toBe(400);
});

it('previews the actual replacement and stops offering weekdays with no visits',async()=>{
  const current=await (await addresses(request())).json();
  expect(current.addresses.find((a:{uprn:string})=>a.uprn==='week1/Moyle/Friday').weekdayPreview)
    .toMatchObject([{date:'2026-12-27',usualDate:'2026-12-25',colour:'black'}]);
  vi.setSystemTime(new Date('2027-12-31T12:00Z'));
  const last=await (await addresses(request())).json();
  expect(last.addresses).toHaveLength(4);
  vi.setSystemTime(new Date('2028-01-01T12:00Z'));
  expect(await (await addresses(request())).json()).toMatchObject({supported:false,addresses:[],next_step:'council'});
});
