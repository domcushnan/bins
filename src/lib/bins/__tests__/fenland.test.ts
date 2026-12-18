import {expect,it,vi} from 'vitest';
import {fenlandAdapter,fenlandChoices,fenlandDates} from '../adapters/fenland';
import {jointService,jointAddresses,jointSchedule} from '../shared-service';
import {collectionLabel} from '../collection-label';
const code='E07000010',pc='PE15 9NT';
const record={PremiseID:123,LocalAuthority:'Fenland'};
const home={...record,Address1:' ',Address2:'11',Street:'Sample Road',Town:'March',Postcode:'PE159NT'};
const visit={...record,BinType:'WASTE',CollectionDate:'2026-12-29'};
const now=new Date('2026-12-18T14:00Z');

it('offers only distinct, labelled premises for the exact postcode and authority',()=>{
  const other={...home,PremiseID:124};
  expect(fenlandChoices([home,home,{...other,Postcode:'PE13 3LQ'}],pc))
    .toEqual([{postcode:pc,uprn:'fen-123',display:'11 Sample Road, March, PE15 9NT'}]);
  expect(fenlandChoices([home,other],pc)).toEqual([]);
  expect(fenlandChoices([home,{...home,Address2:'12'}],pc)).toEqual([]);
  expect(()=>fenlandChoices([{...home,LocalAuthority:'Rotherham'}],pc)).toThrow();
});
it('retains same-day food, skips elapsed visits and never moves already adjusted dates',()=>{
  const dates=fenlandDates([visit,visit,{...visit,BinType:'FOOD CADDY'},
    {...visit,BinType:'RECYCLING',CollectionDate:'2027-01-05'},
    {...visit,BinType:'GARDEN',CollectionDate:'2027-01-08'},
    {...visit,CollectionDate:'2026-12-17'}],'123',now);
  expect(dates.map(e=>[e.date,collectionLabel(code,e)])).toEqual([
    ['2026-12-29','Green bin (general waste)'],['2026-12-29','Food caddy'],
    ['2027-01-05','Blue bin (recycling)'],['2027-01-08','Brown bin (subscribers only)']]);
  for(const change of [{PremiseID:125},{LocalAuthority:'Other'},{CollectionDate:'2026-12-32'},{BinType:'UNKNOWN'}]){
    expect(()=>fenlandDates([visit,{...visit,...change}],'123',now)).toThrow();
  }
});
it('checks the original plan and validates membership before fetching a shared calendar',async()=>{
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'error',last_success:null,last_scraped:null,
    base_url:'https://www.fenland.gov.uk',notes:'Council site is behind a Cloudflare challenge; the only reachable data is a third-party API we could not confirm belongs to the council. No adapter.'};
  expect(jointService(code,plan)).toBe(true);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  const fetcher=vi.fn(async(url:URL)=>Response.json(url.pathname.endsWith('getaddress')?[home]:[{...visit,CollectionDate:'2030-01-02'}]));
  vi.stubGlobal('fetch',fetcher);
  try{
    await jointAddresses(fenlandAdapter,code,pc);
    expect(await jointSchedule(fenlandAdapter,code,pc,'fen-456')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const load=()=>jointSchedule(fenlandAdapter,code,pc,'fen-123');
    const [a,b]=await Promise.all([load(),load()]);
    expect(a?.collections).toHaveLength(1);
    expect(a).toEqual(b);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0].searchParams.get('premisesid')).toBe('123');
  } finally {vi.unstubAllGlobals();}
});
