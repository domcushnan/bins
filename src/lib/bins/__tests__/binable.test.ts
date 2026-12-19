import {standardContainers,withStandardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {it,expect,vi,afterEach} from 'vitest';
import {binableEvents,payload,requestSchema} from '../binable';
import {POST} from '@/app/api/bins/binable/route';
vi.mock('../postcodes',()=>({lookupPostcode:async()=>({status:'found',match:{gss_code:'E06000018'}})}));
afterEach(()=>vi.unstubAllGlobals());
const input={code:'E06000018',postcode:'ng7 1nw',street:'Sample Street',houseNumber:'12A',consent:true};
const address=payload(requestSchema.parse(input));
const provider={name:'ReCollect (Example)'};
const collections={residualWaste:{dates:['2026-12-16','2026-12-30','2026-12-30']},
  reusableMaterials:{dates:['2026-12-22']},bio:{dates:[]}};
const reply={provider,address,collections};
const now=new Date('2026-12-18T12:00:00Z');
it('keeps published dates including the moved Tuesday and removes old and duplicate events',()=>{
  expect(binableEvents(reply,address,now).map(e=>[e.date,e.bin_type,e.dateSource])).toEqual([
    ['2026-12-22','recycling','calendar'],['2026-12-30','general','calendar']]);
});
it('rejects ambiguous and incomplete mappings',()=>{
  for(const invalid of [{address:{...address,houseNumber:'12'}},{provider:{name:'other'}},
    {collections:{...collections,bio:{dates:['2027-01-01']}}},
    {collections:{residualWaste:{dates:['2650-01-16']}}},
    {collections:{residualWaste:{dates:['2027-02-30']}}}]){
    expect(binableEvents({...reply,...invalid},address,now)).toEqual([]);
  }
});
const send=(override:object={},handler=POST)=>handler(new Request('https://example.org/api/bins/binable',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,...override})}));
it('requires consent, a supported city and matching authority',async()=>{
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  for(const override of [{consent:false},{code:'E08000021'},{code:'W06000023'},{houseNumber:'12 / 14'}])
    expect((await send(override)).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
it('shares concurrent calls and returns only dated events and cache times',async()=>{
  const fetcher=vi.fn(async()=>Response.json({...reply,collections:{residualWaste:{dates:[new Date(Date.now()+86400000).toISOString().slice(0,10)]}}}));
  vi.stubGlobal('fetch',fetcher);
  const [a,b]=await Promise.all([send(),send()]);
  expect(a.status).toBe(200);
  expect(b.headers.get('Cache-Control')).toContain('no-store');
  expect(await b.text()).not.toContain(address.street);
  expect((await send()).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('separates Nottingham New Year clashes from API visits even across midnight',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(new Date('2027-01-01T23:40Z'));
    const fetcher=vi.fn(async()=>Response.json({...reply,address:{...address,houseNumber:'26'},
      collections:{reusableMaterials:{dates:['2027-01-01','2027-01-02','2027-01-15']}}}));
    vi.stubGlobal('fetch',fetcher);
    for(const time of ['2027-01-01T23:40Z','2027-01-02T00:05Z']){
      vi.setSystemTime(new Date(time));
      const r=await send({houseNumber:'26'});
      expect(r.status).toBe(200);
      const data=await r.json();
      expect(data.newYearConflict).toEqual(['recycling']);
      expect(data.collections).toHaveLength(1);
      expect(data.collections[0].date).toBe('2027-01-15');
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});
it('respects provider cooldown',async()=>{
  const fetcher=vi.fn(async()=>new Response('',{status:429,headers:{'Retry-After':'300'}}));
  vi.stubGlobal('fetch',fetcher);
  const limited=await send({houseNumber:'22'});
  expect(limited.status).toBe(429);
  expect(limited.headers.get('Retry-After')).toBe('300');
  expect((await send({houseNumber:'23'})).status).toBe(429);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('keeps Newcastle garden dates separate and does not transfer the mapping to other cities',()=>{
  const data={...reply,collections:{...collections,hedgeTreeTrimming:{dates:['2027-03-05']}}};
  const home={...address,city:'Newcastle upon Tyne',zip:'NE34XE'};
  expect(binableEvents(data,address,now)).toEqual([]);
  expect(binableEvents({...data,address:home},home,now).at(-1)).toMatchObject({bin_type:'garden',date:'2027-03-05'});
});

it('checks local provider, town and service mappings',()=>{
  expect(requestSchema.safeParse({...input,code:'E07000219',postcode:'CV12 8AA'}).success).toBe(false);
  for(const [city,key,bin,colour] of [
    ['Sheffield','paper','recycling','blue'],['Sheffield','reusableMaterials','recycling','brown'],
    ['Norwich','bio','food','unknown'],['Nuneaton','hedgeTreeTrimming','garden','green']]){
    const home={...address,city};
    const data={provider:{name:city+' Council'},address:home,collections:{[key]:{dates:['2026-12-21']}}};
    expect(binableEvents(data,home,now)[0]).toMatchObject({bin_type:bin,colour});
    expect(binableEvents({...data,provider},home,now)).toEqual([]);
  }
});

it('merges Brighton paper only on shared recycling dates and identifies food only during the garden pause',()=>{
  const home={...input,code:'E06000043',postcode:'bn2 8rb'};
  expect(requestSchema.safeParse({...home,postcode:'BN3 1AA'}).success).toBe(false);
  const expected=payload(requestSchema.parse(home));
  const day={dates:['2026-12-24']};
  const raw={address:expected,provider:{name:'Brighton & Hove City Council'},
    collections:{residualWaste:day,reusableMaterials:day,paper:day,bio:day}};
  expect(binableEvents(raw,expected,now).map(x=>[x.bin_type,x.notes])).toEqual([
    ['general',undefined],['recycling',undefined],['food','Food waste']]);
  const split={reusableMaterials:day,paper:{dates:['2026-12-24','2026-12-30']}};
  expect(binableEvents({...raw,collections:split},expected,now).map(x=>[x.date,x.notes])).toEqual([
    ['2026-12-24',undefined],['2026-12-30','Paper recycling']]);
  const multi={bio:{dates:['2026-12-18','2026-12-19','2027-01-02','2027-01-04']}};
  expect(binableEvents({...raw,collections:multi},expected,now).map(x=>x.bin_type))
    .toEqual(['other','food','food','other']);
  expect(binableEvents({...raw,provider},expected,now)).toEqual([]);
});

it('keeps Edinburgh provider dates separate from street estimates and refuses suspended Fridays',()=>{
  const expected=payload(requestSchema.parse({...input,postcode:'EH13 0RQ',code:'S12000036'}));
  const raw={address:expected,provider:{name:'The City of Edinburgh Council'},
    collections:{bio:{dates:['2026-12-23']},residualWaste:{dates:['2026-12-30']}}};
  expect(binableEvents(raw,expected,now)).toMatchObject([
    {bin_type:'other',dateSource:'calendar',notes:'Organic waste (type unconfirmed)'},
    {bin_type:'general',dateSource:'calendar'}]);
  expect(binableEvents({...raw,provider},expected,now)).toEqual([]);
  for(const date of ['2026-12-25','2027-01-01']){
    expect(binableEvents({...raw,collections:{residualWaste:{dates:[date]}}},expected,now)).toEqual([]);
    const visits=binableEvents({...raw,collections:{
      reusableMaterials:{dates:[date]},bio:{dates:['2026-12-24','2026-12-31','2027-01-07','2027-01-14']},
    }},expected,now);
    expect(visits.map(c=>c.date)).toEqual(['2026-12-24','2026-12-31','2027-01-07','2027-01-14']);
    // Device copies retain service fields but strip the optional equipment array.
    expect(collectionLabel('S12000036',visits[0])).toBe('Food waste · Grey outdoor food bin');
    expect(collectionLabel('S12000036',visits[3])).toBe('Organic waste (type unconfirmed)');
  }
});

it('restricts Eastleigh town lookups and preserves the glass box and garden conditions',()=>{
  const code='E07000086';
  const data={...input,code,postcode:'so502ab'};
  const addr=payload(requestSchema.parse(data));
  expect(addr.city).toBe('Eastleigh');
  expect(requestSchema.safeParse({...data,postcode:'SO53 2FT'}).success).toBe(true);
  expect(requestSchema.safeParse({...data,postcode:'SO30 2AB'}).success).toBe(false);
  expect(requestSchema.safeParse({...data,consent:false}).success).toBe(false);
  const result={provider:{name:'Eastleigh Borough Council'},address:addr,collections:{
    bio:{dates:['2026-12-24']},residualWaste:{dates:['2027-01-02']},
    reusableMaterials:{dates:['2026-12-24']},hedgeTreeTrimming:{dates:['2026-12-24']},
  }};
  expect(binableEvents(result,addr,now).map(c=>[c.date,c.bin_type,c.notes])).toEqual([
    ['2026-12-24','food','Food waste'],['2026-12-24','recycling','Green recycling bin and black glass box'],
    ['2026-12-24','garden','Garden waste (subscribers only)'],['2027-01-02','general','Black household bin'],
  ]);
  expect(binableEvents({...result,provider},addr,now)).toEqual([]);
  expect(binableEvents({...result,address:{...addr,zip:'SO532FT'}},addr,now)).toEqual([]);
});

it('keeps Chichester food and garden separate and matches paper to the same burgundy bin',()=>{
  const data={...input,code:'E07000225',postcode:'PO19 3FP'};
  expect(requestSchema.safeParse({...data,postcode:'PO20 8AA'}).success).toBe(false);
  const addr=payload(requestSchema.parse(data));
  expect(addr.city).toBe('Chichester');
  const mixed={dates:['2026-12-29']};
  const result={provider:{name:'Chichester District Council'},address:addr,collections:{
    bio:{dates:['2026-12-18']},residualWaste:{dates:['2026-12-21']},
    reusableMaterials:mixed,paper:mixed,hedgeTreeTrimming:{dates:['2026-12-18']},
  }};
  expect(binableEvents(result,addr,now).map(c=>[c.date,c.bin_type,c.notes])).toEqual([
    ['2026-12-18','food','Food waste'],['2026-12-18','garden','Garden waste (subscribers only)'],
    ['2026-12-21','general','Black general waste bin'],['2026-12-29','recycling','Burgundy recycling bin'],
  ]);
  expect(binableEvents({...result,collections:{...result.collections,paper:{dates:['2026-12-30']}}},addr,now)).toEqual([]);
  expect(binableEvents({...result,provider},addr,now)).toEqual([]);
  expect(binableEvents({...result,address:{...addr,houseNumber:'99'}},addr,now)).toEqual([]);
});

it('applies the Chichester garden pause to garden waste alone',()=>{
  const addr=payload(requestSchema.parse({...input,code:'E07000225',postcode:'PO19 5EB'}));
  const group={dates:['2026-12-18','2026-12-19','2027-01-03','2027-01-04']};
  const result={provider:{name:'Chichester District Council'},address:addr,
    collections:{bio:group,hedgeTreeTrimming:group}};
  const events=binableEvents(result,addr,now);
  expect(events.filter(c=>c.bin_type==='garden').map(c=>c.date)).toEqual(['2026-12-18','2027-01-04']);
  expect(events.filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(group.dates);
});

it('matches Edinburgh glass only for a listed street and both dates, and scopes food to the garden pause',()=>{
  const base=payload(requestSchema.parse({...input,postcode:'EH13 0RQ',code:'S12000036'}));
  function read(street:string,refuse='2026-12-30',bio=['2026-12-23','2026-12-30','2027-01-06','2027-01-13']){
    const address={...base,street};
    return binableEvents({address,provider:{name:'The City of Edinburgh Council'},
      collections:{bio:{dates:bio},residualWaste:{dates:[refuse]},reusableMaterials:{dates:['2026-12-23']}}},address,now);
  }
  const rows=read('BONALY WESTER');
  const code='S12000036';
  const enriched=withStandardContainers({gss_code:code,collections:rows}).collections;
  expect(enriched.map(c=>collectionLabel(code,c))).toEqual([
    'Food waste · Grey outdoor food bin','Mixed recycling · Green bin','Glass · Blue box',
    'Food waste · Grey outdoor food bin','General waste · Grey wheelie bin',
    'Food waste · Grey outdoor food bin','Organic waste (type unconfirmed)',
  ]);
  expect(enriched.at(-1)?.standardContainers).toBeUndefined();
  expect(standardContainers(code,{...rows[0],dateSource:'estimate'})).toEqual([]);
  expect(standardContainers(code,{...rows[0],notes:'Communal'})).toEqual([]);
  expect(rows.filter(c=>c.bin_type==='glass').map(c=>c.date)).toEqual(['2026-12-23']);
  expect(rows.filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(['2026-12-23','2026-12-30','2027-01-06']);
  expect(rows.at(-1)?.bin_type).toBe('other');
  for(const wrong of [read('Bonaly Road'),read('Bonaly Wester','2026-12-31'),read('Moira Terrace')])
    expect(wrong.some(c=>c.bin_type==='glass')).toBe(false);
  expect(read('Bonaly Wester',undefined,['2026-12-23','2027-01-06']).some(c=>c.bin_type==='food')).toBe(false);
});

it('limits the Chichester expansion to checked PO18 and PO19 postcode lists with consent',async()=>{
  const {homeSuggestions}=await import('../home-suggestions');
  const code='E07000225';
  for(const [postcode,count] of [['PO19 3AP',24],['PO19 3AL',17],['PO19 3AN',12],['PO19 6BX',9],['PO18 0PR',29],['PO18 0GE',6],['PO19 5EB',49]] as const){
    const data={...input,code,postcode:postcode.replace(' ','').toLowerCase()};
    expect(requestSchema.safeParse(data).success).toBe(true);
    expect(requestSchema.safeParse({...data,consent:false}).success).toBe(false);
    const homes=homeSuggestions(code,postcode)!;
    expect(homes).toHaveLength(count);
    expect(new Set(homes).size).toBe(count);
  }
  for(const postcode of ['PO18 0PP','PO18 1PR','PO18 0GG','PO20 8AA']){
    expect(requestSchema.safeParse({...input,code,postcode}).success).toBe(false);
    expect(homeSuggestions(code,postcode)).toBeUndefined();
  }
});

it('routes every open Chichester label to its postal town only with consent',async()=>{
  const {default:source}=await import('../chichester-suggestions.json');
  const lists:Record<string,string[]>=JSON.parse(source.buildings);
  const towns=new Set<string>();
  for(const [postcode,homes] of Object.entries(lists)){
    const unique=new Set(homes.map(h=>h.toLowerCase()));
    expect(unique.size).toBeGreaterThan(0);
    expect(unique.size).toBe(homes.length);
    for(const home of homes){
      const [houseNumber,...street]=home.split(' ');
      const fields={code:'E07000225',postcode,houseNumber,street:street.join(' ')};
      const addr=payload(requestSchema.parse({...fields,consent:true}));
      if(addr.city!==(postcode.startsWith('RH14 ')?'Billingshurst':postcode.startsWith('GU28 ')?'Petworth':'Chichester'))throw Error('Unexpected postal town');
      towns.add(addr.city);
    }
    expect(requestSchema.safeParse({...input,code:'E07000225',postcode,consent:false}).success).toBe(false);
  }
  expect([...towns].sort()).toEqual(['Billingshurst','Chichester','Petworth']);
});

it('routes checked Chichester postcodes by postal town and requires the district provider',async()=>{
  const {homeSuggestions}=await import('../home-suggestions');
  const code='E07000225';
  for(const [postcode,city,n] of [['PO18 9BL','Chichester',4],['PO20 8FG','Chichester',35],['PO20 0RB','Chichester',2],['GU28 0EH','Petworth',17],
    ['GU28 0AS','Petworth',8],['GU28 0AZ','Petworth',8],['GU28 0BD','Petworth',11],['PO20 8EJ','Chichester',32],
    ['PO20 8PR','Chichester',26],['PO20 2ER','Chichester',9],['GU28 0FB','Petworth',5],
    ['GU28 9LS','Petworth',3],['GU28 0BX','Petworth',5],['GU28 0FH','Petworth',4],['PO20 8EG','Chichester',25],['PO20 8HH','Chichester',32],
    ['PO20 8EF','Chichester',41],['PO20 8EU','Chichester',35],['PO20 8BZ','Chichester',25],['RH14 0LZ','Billingshurst',18],
    ['RH14 0NA','Billingshurst',16],['RH14 0NE','Billingshurst',8],
    ['RH14 0PP', 'Billingshurst', 8],['RH14 0NP', 'Billingshurst', 20]] as const){
    const addr=payload(requestSchema.parse({...input,code,postcode:postcode.toLowerCase()}));
    expect(addr.city).toBe(city);
    expect(homeSuggestions(code,postcode)).toHaveLength(n);
    const record={provider:{name:'Chichester District Council'},address:addr,collections:{bio:{dates:['2026-12-21']}}};
    expect(binableEvents(record,addr,now)[0].bin_type).toBe('food');
    expect(binableEvents({...record,provider},addr,now)).toEqual([]);
    expect(binableEvents({...record,address:{...addr,city:'Other'}},addr,now)).toEqual([]);
  }
  expect(homeSuggestions(code,'PO19 6FX')).toBeUndefined();
  expect(requestSchema.safeParse({...input,code,postcode:'PO19 6FX'}).success).toBe(true);
  for(const postcode of ['PO18 9BM','GU28 9LT','GU27 3SX','RH14 0ZZ','GU28 0BB'])
    expect(requestSchema.safeParse({...input,code,postcode}).success).toBe(false);
  for(const postcode of ['GU28 0EH','RH14 0LZ','RH14 0NA','RH14 0NE','RH14 0PP','RH14 0NP'])
    expect(requestSchema.safeParse({...input,postcode}).success).toBe(false);
});

it('retains all Sheffield streams when the calendar includes a green bin',async()=>{
  const {collectionLabel}=await import('../collection-label');
  const {standardContainers}=await import('../containers');
  const home={...address,city:'Sheffield',zip:'S104DA'};
  const data={address:home,provider:{name:'Sheffield'},collections:{
    paper:{dates:['2026-12-21']},residualWaste:{dates:['2026-12-28']},
    reusableMaterials:{dates:['2027-01-04']},hedgeTreeTrimming:{dates:['2027-02-22']},
  }};
  const rows=binableEvents(data,home,now);
  expect(rows.map(c=>[c.date,c.bin_type,c.colour])).toEqual([
    ['2026-12-21','recycling','blue'],['2026-12-28','general','black'],
    ['2027-01-04','recycling','brown'],['2027-02-22','garden','green'],
  ]);
  for(const c of rows){
    expect(standardContainers('E08000039',c)).toMatchObject([{kind:'bin',colour:c.colour}]);
  }
  expect(collectionLabel('E08000039',rows[3])).toContain('subscribers only');
  expect(binableEvents({...data,collections:{...data.collections,unmapped:{dates:['2027-01-12']}}},home,now)).toEqual([]);
});

it.each([['GU28 0BD','Petworth',5],['PO19 8RX','Chichester',1]] as const)(
  'requires an exact Chichester district house suffix at %s',async(postcode,city,count)=>{
    const {homeSuggestions}=await import('../home-suggestions');
    const code='E07000225';
    const labels=homeSuggestions(code,postcode)!.filter(s=>/^\d+[A-Z] /.test(s));
    expect(labels).toHaveLength(count);
    for(const label of labels){
      const [houseNumber,...parts]=label.split(' ');
      const address=payload(requestSchema.parse({...input,code,postcode,houseNumber,street:parts.join(' ')}));
      expect(address).toMatchObject({city,houseNumber});
      const record={address,provider:{name:'Chichester District Council'},collections:{bio:{dates:['2026-12-21']}}};
      expect(binableEvents(record,address,now)).toHaveLength(1);
      expect(binableEvents({...record,address:{...address,houseNumber:houseNumber.slice(0,-1)}},address,now)).toEqual([]);
    }
  });

it('keeps future Nottingham visits when an unmapped stream is entirely in the past',()=>{
  const withBio=(dates:string[])=>binableEvents({...reply,collections:{...collections,bio:{dates}}},address,now);
  expect(withBio(['2026-12-16'])).toEqual(binableEvents(reply,address,now));
  expect(withBio(['2026-12-16','2026-12-18'])).toEqual([]);
  expect(withBio(['2026-11-31'])).toEqual([]);
});
it('only merges upcoming Chichester paper dates paired with mixed recycling',()=>{
  const home=payload(requestSchema.parse({...input,code:'E07000225',postcode:'GU28 9LS'}));
  const events=(dates:string[])=>binableEvents({address:home,provider:{name:'Chichester District Council'},
    collections:{paper:{dates},reusableMaterials:{dates:['2026-12-22']}}},home,now);
  expect(events(['2026-12-10','2026-12-22'])).toMatchObject([{date:'2026-12-22',bin_type:'recycling'}]);
  expect(events(['2026-12-10','2026-12-23'])).toEqual([]);
  expect(events(['bad','2026-12-22'])).toEqual([]);
});
it('refreshes an unusable provider response after five minutes and then shares the corrected calendar',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(now);
    vi.resetModules();
    const {POST:request}=await import('@/app/api/bins/binable/route');
    const home={...address,houseNumber:'33'};
    const fetcher=vi.fn().mockResolvedValueOnce(Response.json(reply))
      .mockResolvedValueOnce(Response.json({...reply,address:home}));
    vi.stubGlobal('fetch',fetcher);
    const run=()=>send({houseNumber:'33'},request);
    expect((await run()).status).toBe(404);
    vi.advanceTimersByTime(299999);
    expect((await run()).status).toBe(404);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    const recovered=await run();
    expect(recovered.status).toBe(200);
    const data=await recovered.json();
    expect(Date.parse(data.expires_at)-Date.parse(data.cached_at)).toBe(3600000);
    vi.advanceTimersByTime(600000);
    expect((await run()).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});

it('keeps a real provider 404 cached beyond the short recovery window',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(now);
    vi.resetModules();
    const {POST:request}=await import('@/app/api/bins/binable/route');
    const fetcher=vi.fn(async()=>new Response(null,{status:404}));
    vi.stubGlobal('fetch',fetcher);
    for(const delay of [0,600000]){
      vi.advanceTimersByTime(delay);
      expect((await send({houseNumber:'34'},request)).status).toBe(404);
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});

it.each([
  ['2026-12-21T23:48:23.456Z','2026-12-22T00:00:00.000Z'],
  ['2027-06-21T22:48:23.456Z','2027-06-21T23:00:00.000Z'],
])('refreshes a spent service at London midnight without losing the original check time (%s)',async(start,boundary)=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(new Date(start));
    vi.resetModules();
    const {POST:request}=await import('@/app/api/bins/binable/route');
    const home={...address,houseNumber:'35'};
    const run=()=>send({houseNumber:'35'},request);
    const day=start.slice(0,8);
    const calendar=(visit:string)=>Response.json({provider,address:home,collections:{
      residualWaste:{dates:[day+visit]},reusableMaterials:{dates:[day+'28']}}});
    const fetcher=vi.fn().mockResolvedValueOnce(calendar('21')).mockResolvedValueOnce(calendar('29'));
    vi.stubGlobal('fetch',fetcher);
    const first=await (await run()).json();
    expect(first.cached_at).toBe(start);
    expect(first.expires_at).toBe(boundary);
    vi.setSystemTime(Date.parse(boundary)-1);
    expect((await (await run()).json()).cached_at).toBe(start);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    const pair=await Promise.all([run(),run()]);
    for(const res of pair){
      const data=await res.json();
      expect(data.collections.map((c:{date:string})=>c.date)).toEqual([day+'28',day+'29']);
      expect(data.cached_at).toBe(boundary);
    }
    expect(fetcher).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});

it('retains a complete calendar over midnight and drops only the past visit',async()=>{
  vi.useFakeTimers();
  try{
    vi.setSystemTime(new Date('2026-12-21T23:46:00Z'));
    vi.resetModules();
    const {POST:request}=await import('@/app/api/bins/binable/route');
    const home={...address,houseNumber:'36'};
    const run=()=>send({houseNumber:'36'},request);
    const fetcher=vi.fn(async()=>Response.json({provider,address:home,collections:{
      residualWaste:{dates:['2026-12-21','2027-01-04']},reusableMaterials:{dates:['2026-12-28']}}}));
    vi.stubGlobal('fetch',fetcher);
    const first=await (await run()).json();
    expect(first.expires_at).toBe('2026-12-22T00:46:00.000Z');
    vi.advanceTimersByTime(900000);
    const second=await (await run()).json();
    expect(second.collections).toHaveLength(2);
    expect(second.cached_at).toBe(first.cached_at);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }finally{vi.useRealTimers();}
});

it('reserves one provider slot for simultaneous lookups of one home, including the postcode check',async()=>{
  vi.resetModules();
  const {POST:request}=await import('@/app/api/bins/binable/route');
  const directory=await import('../postcodes');
  const area=vi.spyOn(directory,'lookupPostcode');
  try{
    const next=new Date(Date.now()+86400000).toISOString().slice(0,10);
    const fetcher=vi.fn(async(_url:string,options:RequestInit)=>Response.json({
      provider,address:JSON.parse(String(options.body)),collections:{residualWaste:{dates:[next]}},
    }));
    vi.stubGlobal('fetch',fetcher);
    const group=await Promise.all(Array.from({length:14},()=>send({},request)));
    expect(group.map(r=>r.status)).toEqual(Array(14).fill(200));
    expect(area).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    for(let i=1;i<=11;i++)expect((await send({houseNumber:String(i)},request)).status).toBe(200);
    expect((await send({houseNumber:'13'},request)).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(12);
    expect((await send({},request)).status).toBe(200);
  }finally{area.mockRestore();}
});

it('releases a failed shared postcode check so a later retry can return dates',async()=>{
  vi.resetModules();
  const {POST:request}=await import('@/app/api/bins/binable/route');
  const directory=await import('../postcodes');
  const area=vi.spyOn(directory,'lookupPostcode').mockRejectedValueOnce(new Error('directory offline'));
  try{
    const next=new Date(Date.now()+86400000).toISOString().slice(0,10);
    const fetcher=vi.fn(async()=>Response.json({...reply,collections:{residualWaste:{dates:[next]}}}));
    vi.stubGlobal('fetch',fetcher);
    const failed=await Promise.all([send({},request),send({},request)]);
    expect(failed.map(r=>r.status)).toEqual([503,503]);
    expect(area).toHaveBeenCalledTimes(1);
    expect(fetcher).not.toHaveBeenCalled();
    const recovered=await send({},request);
    expect(recovered.status).toBe(200);
    expect((await recovered.json()).collections[0].date).toBe(next);
    expect(area).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
  }finally{area.mockRestore();}
});

it('checks the postal town against the unit even when Chichester is the provider for both towns',()=>{
  const fields={...input,postcode:'rh140na',code:'E07000225'};
  expect(requestSchema.safeParse({...fields,consent:false}).success).toBe(false);
  const addr=payload(requestSchema.parse(fields));
  expect(addr.city).toBe('Billingshurst');
  const source={provider:{name:'Chichester District Council'},address:addr,collections:{
    paper:{dates:['2026-12-24']},reusableMaterials:{dates:['2026-12-24']},
    bio:{dates:['2026-12-21']},residualWaste:{dates:['2027-01-02']},
  }};
  expect(binableEvents(source,addr,now).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-21','food'],['2026-12-24','recycling'],['2027-01-02','general'],
  ]);
  for(const other of [{...addr,city:'Chichester'},{...addr,zip:'GU280EH'},{...addr,zip:'RH140ZZ'}]){
    expect(binableEvents({...source,address:other},other,now)).toEqual([]);
  }
});

it('requires consent, exact home and provider for manual Chichester units without mapped houses',async()=>{
  const {default:units}=await import('../chichester-manual.json');
  const {homeSuggestions}=await import('../home-suggestions');
  const code='E07000225';
  expect(new Set(units).size).toBe(226);
  for(const zip of units){
    const postcode=zip.slice(0,-3)+' '+zip.slice(-3);
    expect(homeSuggestions(code,postcode)).toBeUndefined();
    const row={...input,code,postcode};
    expect(requestSchema.safeParse({...row,consent:false}).success).toBe(false);
    expect(requestSchema.safeParse({...row,code:'E06000018'}).success).toBe(false);
    const addr=payload(requestSchema.parse(row));
    expect(addr.city).toBe(({GU28:'Petworth',PO20:'Chichester',RH14:'Billingshurst'} as Record<string,string>)[zip.slice(0,4)]);
    const response={address:addr,provider:{name:'Chichester District Council'},collections:{bio:{dates:['2026-12-21']}}};
    expect(binableEvents(response,addr,now)).toHaveLength(1);
    expect(binableEvents({...response,provider},addr,now)).toEqual([]);
    expect(binableEvents({...response,address:{...addr,houseNumber:'999'}},addr,now)).toEqual([]);
  }
});
