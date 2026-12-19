import {it,expect,vi} from 'vitest';
import {savedAfterLookupFailure,recentSelection,readCopy,compareVisits,lifetime,shorterCalendar,olderProviderCalendar} from '../device-calendar';
import type {BinSchedule} from '../types';
const now=new Date('2027-06-20T23:15:00Z');
const home:BinSchedule={
  council:'Nottingham',gss_code:'E06000018',address:'12B Fictional Road, NG7 1NW',postcode:'NG7 1NW',
  uprn:'',provider:'binable',cached_at:'2027-06-20T22:05:00Z',expires_at:'2027-06-20T23:05:00Z',
  collections:['2027-06-20','2027-06-21','2027-06-28'].map(date=>({
    date,colour:'unknown',dateSource:'calendar',frequency:'unknown',bin_type:'general'})),
};
it('keeps only upcoming London dates, discarding foreign fields and identifiers',()=>{
  const copy=readCopy(JSON.stringify({...home,uprn:'bad',different:true}),now);
  expect(copy?.collections.map(c=>c.date)).toEqual(['2027-06-21','2027-06-28']);
  expect(copy?.uprn).toBe('');
  expect(copy).not.toHaveProperty('different');
});
it('expires from the provider check, rejects damaged or empty copies',()=>{
  expect(readCopy(JSON.stringify(home),new Date(Date.parse(home.cached_at)+lifetime))).toBeNull();
  expect(readCopy('{',now)).toBeNull();
  for(const update of [{postcode:'NG7 1NA'},{provider:'other'},{collections:[]},{collections:[home.collections[0]]},
    {collections:[{...home.collections[2],date:'2027-06-31'}]},{cached_at:'2027-06-21T00:00:00Z'}]){
    expect(readCopy(JSON.stringify({...home,...update}),now)).toBeNull();
  }
});
it('detects changes only at the same home and ignores elapsed visits and order',()=>{
  expect(compareVisits(home,{...home,collections:home.collections.slice(1).reverse()},now)).toEqual({added:0,missing:0});
  expect(compareVisits(home,{...home,address:'13 Sample Road, NG7 1NW'},now)).toBeNull();
  expect(compareVisits(home,{...home,collections:[{...home.collections[1],bin_type:'recycling'}]},now)).toEqual({added:1,missing:2});
});
it('distinguishes selected map points even when their postcode and label match',()=>{
  const point={...home,provider:undefined,uprn:'pm-123456789012',council:'Powys',gss_code:'W06000023',
    address:'Selected property near SY22 6FG',postcode:'SY22 6FG'};
  const restored=readCopy(JSON.stringify(point),now);
  expect(restored?.uprn).toBe(point.uprn);
  expect(compareVisits(point,{...point,uprn:'pm-123456789013'},now)).toBeNull();
  for(const override of [{gss_code:'E06000018'},{uprn:'12345'},{postcode:'SY22 6AF'}])
    expect(readCopy(JSON.stringify({...point,...override}),now)).toBeNull();
});

it('retains Westminster time windows and detects time-only changes',()=>{
  const point={...home,provider:undefined,uprn:'pm-123456789012',council:'Westminster',gss_code:'E09000033',
    address:'12 Fictional Road, W2 2SB',postcode:'W2 2SB'};
  const at=(collectionTimes:string[])=>({...point,collections:[{...home.collections[1],collectionTimes}]});
  const restore=(times:string[])=>readCopy(JSON.stringify(at(times)),now);
  expect(restore(['10:30–12:30'])?.collections[0].collectionTimes).toEqual(['10:30–12:30']);
  expect(restore(['24:00–28:59'])).toBeNull();
  expect(compareVisits(at(['10:30–12:30']),at(['11:00–13:00']),now)).toEqual({added:1,missing:1});
});
it('can restore weekly Swale food reminders',()=>{
  const point={...home,provider:undefined,uprn:'pm-123456789012',council:'Swale',gss_code:'E07000113',
    address:'12 Fictional Road, ME13 7EG',postcode:'ME13 7EG',
    collections:[{...home.collections[1],bin_type:'food',frequency:'weekly'}]};
  expect(readCopy(JSON.stringify(point),now)?.collections[0].frequency).toBe('weekly');
});

it.each(['W06000023','W06000013','S12000047'])('restores a numbered map choice for %s only with a matching postcode',gss_code=>{
  const point={...home,gss_code,provider:undefined,uprn:'pm-123456789012',address:'12 Sample Road, SY21 7TW',postcode:'SY21 7TW'};
  expect(readCopy(JSON.stringify(point),now)?.address).toBe(point.address);
  expect(readCopy(JSON.stringify({...point,postcode:'SY21 7TL'}),now)).toBeNull();
});

it('rejects saved East Renfrewshire visits superseded by the festive notice',()=>{
  const point={...home,cached_at:'2026-12-18T09:00:00Z',expires_at:'2026-12-18T10:00:00Z',gss_code:'S12000011',provider:undefined,uprn:'pm-123456789012',address:'12 Sample Road, G76 7JD',postcode:'G76 7JD'};
  const restore=(date:string,colour:string)=>readCopy(JSON.stringify({...point,collections:[{...home.collections[1],date,colour}]}),new Date('2026-12-18T09:30:00Z'));
  expect(restore('2026-12-25','blue')).toBeNull();
  expect(restore('2027-01-01','grey')).toBeNull();
  expect(restore('2027-01-06','brown')).toBeNull();
  expect(restore('2027-01-08','brown')).toBeTruthy();
});

it('only reuses an opted-in exact selection before both expiry limits and London midnight',()=>{
  const checked=new Date('2027-06-20T22:45Z');
  const raw=JSON.stringify(home);
  expect(recentSelection(raw,home,checked)?.collections).toHaveLength(3);
  expect(recentSelection(null,home,checked)).toBeNull();
  for(const change of [{address:'12 Fictional Road, NG7 1NW'},{postcode:'NG7 1NA'},
    {gss_code:'E08000021'},{provider:undefined},{uprn:'pm-123456'}])
    expect(recentSelection(raw,{...home,...change},checked)).toBeNull();
  expect(recentSelection(raw,home,new Date('2027-06-20T23:00Z'))).toBeNull();
  expect(recentSelection(JSON.stringify({...home,expires_at:checked.toISOString()}),home,checked)).toBeNull();
  expect(recentSelection(JSON.stringify({...home,cached_at:'2027-06-20T21:45Z'}),home,checked)).toBeNull();
});

it('keeps selected points separate and never reuses a calendar with an unresolved zone',()=>{
  const point={...home,provider:undefined,uprn:'pm-123456789012',gss_code:'W06000023',
    address:'Selected property near SY22 6FG',postcode:'SY22 6FG'};
  const at=new Date('2027-06-20T22:30Z');
  expect(recentSelection(JSON.stringify(point),point,at)?.uprn).toBe(point.uprn);
  expect(recentSelection(JSON.stringify(point),{...point,uprn:'pm-123456789013'},at)).toBeNull();
  const zone={...point,gss_code:'E07000033'};
  expect(recentSelection(JSON.stringify(zone),zone,at)).toBeNull();
});

it('discards South Ayrshire holiday closures and superseded caddy dates on device',()=>{
  const point={...home,cached_at:'2026-12-18T09:00:00Z',expires_at:'2026-12-18T10:00:00Z',gss_code:'S12000028',provider:undefined,uprn:'pm-123456789012',address:'12 Sample Road, KA7 4DA',postcode:'KA7 4DA'};
  const restore=(date:string,dateSource='council')=>readCopy(JSON.stringify({...point,collections:[{...home.collections[1],date,bin_type:'food',dateSource}]}),new Date('2026-12-18T09:30:00Z'));
  expect(restore('2026-12-25')).toBeNull();
  expect(restore('2027-01-01')).toBeNull();
  expect(restore('2026-12-26')).toBeNull();
  expect(restore('2026-12-26','holiday')).toBeTruthy();
  expect(restore('2026-12-23')).toBeTruthy();
});

it('reuses only the same explicit Bolsover choice and never compares A with B',()=>{
  const at=new Date('2026-12-19T00:30Z');
  const point:BinSchedule={...home,gss_code:'E07000033',provider:undefined,uprn:'pm-12345678',
    address:'12 Sample Road, NG19 8SZ',postcode:'NG19 8SZ',
    cached_at:'2026-12-19T00:00:00Z',expires_at:'2026-12-19T01:00:00Z',
    collections:[{...home.collections[0],date:'2026-12-24',dateSource:'holiday'}]};
  const a:BinSchedule={...point,bolsoverCalendar:'A'};
  const b:BinSchedule={...point,bolsoverCalendar:'B'};
  const raw=JSON.stringify(b);
  expect(recentSelection(raw,b,at)?.bolsoverCalendar).toBe('B');
  expect(recentSelection(raw,a,at)).toBeNull();
  expect(recentSelection(raw,point,at)).toBeNull();
  expect(recentSelection(JSON.stringify(point),b,at)).toBeNull();
  expect(compareVisits(a,b,at)).toBeNull();
  expect(compareVisits(b,b,at)).toEqual({added:0,missing:0});
  expect(readCopy(JSON.stringify({...a,bolsoverCalendar:'C'}),at)).toBeNull();
  expect(readCopy(JSON.stringify({...home,bolsoverCalendar:'A'}),now)).toBeNull();
});

it('reuses a recent Bolsover retrieval while preserving the actual source age',()=>{
  const at=new Date('2026-12-19T04:34:00Z');
  const point:BinSchedule={...home,gss_code:'E07000033',provider:undefined,uprn:'pm-12345678',
    address:'12 Sample Road, NG19 8SZ',postcode:'NG19 8SZ',bolsoverCalendar:'B',
    cached_at:'2026-12-19T00:55:00Z',retrieved_at:'2026-12-19T04:30:00Z',expires_at:'2026-12-19T05:30:00Z',
    collections:[{...home.collections[0],date:'2026-12-24',dateSource:'holiday'}]};
  const pick=(changes:Partial<BinSchedule>)=>recentSelection(JSON.stringify({...point,...changes}),point,at);
  expect(pick({})?.cached_at).toBe(point.cached_at);
  expect(pick({bolsoverCalendar:'A'})).toBeNull();
  expect(pick({retrieved_at:undefined})).toBeNull();
  expect(pick({retrieved_at:'2026-12-19T04:35:00Z'})).toBeNull();
  expect(pick({retrieved_at:'2026-12-19T03:34:00Z'})).toBeNull();
  expect(pick({expires_at:at.toISOString()})).toBeNull();
  expect(pick({cached_at:'2026-12-18T04:34:00Z'})).toBeNull();
  expect(pick({cached_at:'2026-12-19T04:32:00Z'})).toBeNull();
});

it('does not extend a Binable copy or carry a map lookup across London midnight',()=>{
  const retrieved_at='2027-06-20T22:56:00Z';
  const point={...home,provider:undefined,uprn:'pm-123456789012',gss_code:'W06000023',
    address:'Selected property near SY22 6FG',postcode:'SY22 6FG',retrieved_at};
  expect(recentSelection(JSON.stringify(point),point,new Date('2027-06-20T23:01Z'))).toBeNull();
  const raw=JSON.stringify({...home,retrieved_at,cached_at:'2027-06-20T21:56:00Z'});
  expect(recentSelection(raw,home,new Date('2027-06-20T22:57Z'))).toBeNull();
});

it('keeps shared Bolsover dates separate from both printed calendars on this device',()=>{
  const at=new Date('2026-12-19T00:30Z');
  const shared:BinSchedule={...home,gss_code:'E07000033',provider:undefined,uprn:'pm-12345678',
    address:'12 Sample Road, NG19 8SZ',postcode:'NG19 8SZ',bolsoverCalendar:'shared',
    cached_at:'2026-12-19T00:00:00Z',expires_at:'2026-12-19T01:00:00Z',
    collections:[
      ...['2026-12-24','2026-12-31'].map(date=>({date,bin_type:'food',colour:'brown',notes:'Food waste caddy',frequency:'unknown',dateSource:'holiday'} as const)),
      {date:'2026-12-31',bin_type:'general',colour:'black',notes:'Black rubbish bin',frequency:'unknown',dateSource:'holiday'},
    ]};
  const raw=JSON.stringify(shared);
  expect(recentSelection(raw,shared,at)?.collections).toHaveLength(3);
  for(const z of ['A','B'] as const)expect(recentSelection(raw,{...shared,bolsoverCalendar:z},at)).toBeNull();
  expect(readCopy(JSON.stringify({...shared,collections:shared.collections.slice(1)}),at)).toBeNull();
  expect(readCopy(raw.replace('general','recycling'),at)).toBeNull();
});

it('reopens the exact Brighton council flat without mixing providers, buildings or service types',()=>{
  const at=new Date('2026-12-19T09:15:00Z');
  const flat:BinSchedule={gss_code:'E06000043',postcode:'BN1 6AQ',uprn:'',council:'Brighton & Hove',
    address:'Flat 2, Example House, Sample Street, BN1 6AQ',
    cached_at:'2026-12-19T09:00:00Z',expires_at:'2026-12-19T10:00:00Z',
    collections:[{date:'2026-12-24',bin_type:'food',colour:'unknown',frequency:'unknown',
      dateSource:'council',notes:'Shared food waste'}]};
  const raw=JSON.stringify(flat);
  expect(recentSelection(raw,flat,at)).toEqual(flat);
  expect(readCopy(raw,new Date('2026-12-20T09:00:00Z'))).toBeNull();
  expect(recentSelection(raw,flat,new Date('2026-12-19T10:00:00Z'))).toBeNull();
  for(const change of [{provider:'binable' as const},{address:'Flat 2, Different House, Sample Street, BN1 6AQ'}]){
    expect(recentSelection(raw,{...flat,...change},at)).toBeNull();
    expect(compareVisits(flat,{...flat,...change},at)).toBeNull();
  }
  for(const bad of [{uprn:'pm-123456'},{address:'Flat 2, BN1 6AQ'},
    {collections:[...flat.collections,...flat.collections]},
    {collections:[{...flat.collections[0],dateSource:'calendar'}]}]){
    expect(readCopy(JSON.stringify({...flat,...bad}),at)).toBeNull();
  }
  const house={...flat,postcode:'BN41 2FE',address:'23B Test Road, BN41 2FE'};
  expect(readCopy(JSON.stringify(house),at)).toEqual(house);
});

it('during a pause reads only a matching unforgotten copy within its original lifetime',()=>{
  let raw:string|null=JSON.stringify(home);
  vi.stubGlobal('localStorage',{getItem:()=>raw});
  try{
    expect(recentSelection(raw,home,now)).toBeNull();
    expect(savedAfterLookupFailure(home,now)?.collections).toHaveLength(2);
    expect(savedAfterLookupFailure({...home,address:'14 Fictional Road, NG7 1NW'},now)).toBeNull();
    expect(savedAfterLookupFailure({...home,postcode:'NG7 1NA'},now)).toBeNull();
    expect(savedAfterLookupFailure({...home,provider:undefined},now)).toBeNull();
    expect(savedAfterLookupFailure(home,new Date(now.getTime()+86400000))).toBeNull();
    raw=null;
    expect(savedAfterLookupFailure(home,now)).toBeNull();
    const point:BinSchedule={...home,gss_code:'E07000033',provider:undefined,uprn:'pm-12345678',
      address:'12 Sample Road, NG19 8SZ',postcode:'NG19 8SZ',bolsoverCalendar:'A'};
    raw=JSON.stringify(point);
    expect(savedAfterLookupFailure(point,now)?.bolsoverCalendar).toBe('A');
    expect(savedAfterLookupFailure({...point,bolsoverCalendar:'B'},now)).toBeNull();
    expect(savedAfterLookupFailure({...point,bolsoverCalendar:undefined},now)).toBeNull();
  }finally{vi.unstubAllGlobals();}
});

it('keeps the original check time and exact map selection after a link-only reply',()=>{
  const selection:BinSchedule={...home,gss_code:'E07000136',provider:'uk-bin-day',
    uprn:'pm-12345678',address:'12 Example Road, PE22 0LB',postcode:'PE22 0LB'};
  const raw=JSON.stringify({...selection,provider:undefined});
  vi.stubGlobal('localStorage',{getItem:()=>raw});
  try{
    const saved=savedAfterLookupFailure(selection,now);
    expect(saved?.cached_at).toBe(home.cached_at);
    expect(saved?.collections.map(c=>c.date)).toEqual(['2027-06-21','2027-06-28']);
    for(const change of [{uprn:'pm-12345679'},{gss_code:'E07000033'},{postcode:'PE21 7NJ'},
      {address:'13 Example Road, PE22 0LB'}]){
      expect(savedAfterLookupFailure({...selection,...change},now)).toBeNull();
    }
    expect(savedAfterLookupFailure(selection,new Date(Date.parse(home.cached_at)+lifetime))).toBeNull();
  }finally{vi.unstubAllGlobals();}
});

it('warns when a refresh stops earlier without splicing old visits into it',()=>{
  const fresh={...home,cached_at:now.toISOString(),collections:[home.collections[1]]};
  expect(shorterCalendar(home,fresh,now)).toEqual({previous:'2027-06-28',current:'2027-06-21'});
  expect(fresh.collections).toHaveLength(1);
  expect(shorterCalendar(home,{...fresh,address:'14 Fictional Road, NG7 1NW'},now)).toBeNull();
  expect(shorterCalendar(home,{...fresh,cached_at:'2027-06-19T22:05:00Z'},now)).toBeNull();
  expect(shorterCalendar(home,{...fresh,collections:[home.collections[0]]},now)).toBeNull();
  expect(shorterCalendar(home,{...fresh,collections:[home.collections[2]]},now)).toBeNull();
  expect(shorterCalendar({...home,collections:[home.collections[1],{...home.collections[2],dateSource:'estimate'}]},fresh,now)).toBeNull();
});

it('distinguishes the actual calendar age from recent delivery for map points',()=>{
  const point={...home,provider:undefined,gss_code:'W06000023',uprn:'pm-12345678',
    address:'Selected property near SY22 6FG',postcode:'SY22 6FG',retrieved_at:now.toISOString(),
    cached_at:new Date(+now-lifetime).toISOString()};
  expect(olderProviderCalendar(point,now)).toBe(true);
  expect(readCopy(JSON.stringify(point),now)).toBeNull();
  expect(olderProviderCalendar(point,new Date(+now-1))).toBe(false);
  for(const patch of [{stale:true},{stored:true},{rotherCopy:true},{retrieved_at:undefined},{uprn:''}])
    expect(olderProviderCalendar({...point,...patch},now)).toBe(false);
});
