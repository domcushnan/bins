import {jointService} from '../shared-service';
import {it,expect,vi} from 'vitest';
import {brentwoodAdapter,brentwoodDates} from '../adapters/brentwood';

const now=new Date('2026-12-18T08:00Z');
const marker=(uprn:string,id='1666',day='MONDAY')=>({properties:{uprn,calendar:'https://www.brentwood.gov.uk/media/'+id,residual_day:day}});
it('only uses one exact property and consistent council calendar',()=>{
  const m=marker('123');
  for(const list of [[marker('124')],[m,m],[marker('123','1660')],[marker('123','9999')]]){
    expect(brentwoodDates(list,'123',now)).toEqual([]);
  }
  const rows=brentwoodDates([marker('124','1658'),m],'123',now);
  expect(rows).toHaveLength(45);
  expect(rows.every(c=>c.notes==='Route 5' && c.dateSource==='calendar')).toBe(true);
  expect(rows.filter(c=>c.bin_type==='food').slice(0,5).map(c=>c.date)).toEqual(['2026-12-21','2026-12-30','2027-01-06','2027-01-12','2027-01-18']);
  expect(brentwoodDates([m],'123',new Date('2027-04-01'))).toEqual([]);
});
it('keeps Saturday holiday shifts and returns only the common services',()=>{
  const rows=brentwoodDates([marker('3','1664','SATURDAY')],'3',now);
  expect(rows.filter(c=>c.date==='2026-12-28').map(c=>c.bin_type)).toEqual(['general','food','recycling']);
  expect(rows.some(c=>c.date==='2026-12-26')).toBe(false);
});
it('filters postcode substring collisions, never asks about an unoffered property and hides map coordinates',async()=>{
  const properties={UPRN:'123',MAP_X:555555,MAP_Y:222222,address:'Example',POSTCODE:'CM13 2PR'};
  const fetcher=vi.fn(async()=>Response.json({features:[{properties},{properties:{...properties,UPRN:'234',POSTCODE:'CM13 2PS'}}]}));
  vi.stubGlobal('fetch',fetcher);
  try{
    expect(await brentwoodAdapter.lookupAddresses("CM13 '")).toEqual([]);
    const choices=await brentwoodAdapter.lookupAddresses('CM13 2PR');
    expect(choices).toEqual([{uprn:'123',display:'Example',postcode:'CM13 2PR'}]);
    expect(await brentwoodAdapter.getCollections({...choices[0],uprn:'234'})).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }finally{vi.unstubAllGlobals();}
});
it('recognises only the original Brentwood placeholder or missing record',()=>{
  const code='E07000068';
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',last_success:null,last_scraped:null,
    base_url:'https://www.brentwood.gov.uk',notes:'Map gives a usual weekday and a route PDF only; no dated lookup.'};
  expect(jointService(code,plan)).toBe(true);
  expect(jointService(code,null)).toBe(true);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...plan,active:true})).toBe(false);
});
