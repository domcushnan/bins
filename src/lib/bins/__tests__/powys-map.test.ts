import {collectionLabel} from '../collection-label';
import {lookupPostcode} from '../postcodes';
import {afterEach,expect,it,vi} from 'vitest';
import {mapEvents,mapLookup} from '../uk-bin-day';
import {mapPoints} from '../powys-map';

const now=new Date('2026-12-18T08:00Z');
const row=(date:string,label:string)=>({date,type:{label}});
const input={uprn:'12345678',council:'W06000023',dates:[
  row('2026-12-21','General Rubbish / Wheelie bin'),row('2026-12-21','Recycling and Food Waste'),
  row('2026-12-21','Recycling and Food Waste'),row('2026-12-14','Recycling and Food Waste'),
  row('2026-12-32','General Rubbish / Wheelie bin'),
]};
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('splits explicitly combined food and recycling and does not project later dates',()=>{
  const rows=mapEvents(input,input.uprn,now);
  expect(rows.map(e=>e.bin_type)).toEqual(['general','recycling','food']);
  expect(rows.every(e=>e.date==='2026-12-21'&&e.dateSource==='council')).toBe(true);
});
it('rejects other properties, other authorities, unsupported labels and link-only responses',()=>{
  for(const change of [{council:'E06000010'},{uprn:'12345679'},{dates:[row('2026-12-21','unknown')]},{deeplink:{}}])
    expect(mapEvents({...input,...change},input.uprn,now)).toEqual([]);
});
it('caps nearby points and retains exact Powys matches even with an offset centre',async()=>{
  const place={postcode:'SY22 6FG',gss_code:'W06000023',council_name:'Powys',latitude:52.775,longitude:-3.07};
  const choices=await mapPoints(place);
  expect(choices.length).toBeGreaterThan(0);
  expect(choices.filter(c=>!c.point?.postcodeMatch)).toHaveLength(250);
  expect(choices.slice(250)).toHaveLength(11);
  expect(choices.slice(250).every(c=>c.point?.postcodeMatch && c.point.distant)).toBe(true);
  expect(new Set(choices.map(a=>a.uprn)).size).toBe(choices.length);
  expect(await mapPoints({...place,gss_code:'E06000011'})).toEqual([]);
  expect(await mapPoints({...place,latitude:undefined})).toEqual([]);
});
it('coalesces requests, rejects stale results and retains the original cache time',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockResolvedValueOnce(Response.json({...input,cached:true,cached_at:'2026-10-01T00:00:00Z'}))
    .mockResolvedValueOnce(Response.json(input));
  vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'ZZ1 1ZZ');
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
  expect(lookup.status==='found' && (await mapPoints(lookup.match)).length).toBe(250);
});

it('keeps labels and references scoped to their selected council',()=>{
  for(const [area,label,type] of [
    ['E06000025','BLACK BIN','general'],['E06000024','Garden waste','garden'],
    ['E08000023','household','general'],['E06000010','Brown Bin','garden'],
  ] as const){
    const data={...input,council:area,dates:[row('2026-12-28',label)]};
    expect(mapEvents(data,input.uprn,now,area)).toMatchObject([{date:'2026-12-28',bin_type:type}]);
    expect(mapEvents(data,input.uprn,now)).toEqual([]);
    expect(mapEvents({...data,dates:[...data.dates,row('2026-12-29','constructor')]},input.uprn,now,area)).toEqual([]);
  }
});

it('distinguishes recycling streams and never invents Warrington food dates',()=>{
  const council='S12000006';
  const dates=[row('2026-12-24','Red lidded bins for Cans and plastics'),
    row('2027-01-07','Blue lidded bins for Paper and cardboard')];
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(d=>d.notes))
    .toEqual(['Cans and plastics','Paper and cardboard']);
  const black={...input,council:'E06000007',dates:[row('2026-12-23','Black Bin')]};
  expect(mapEvents(black,input.uprn,now,'E06000007').map(d=>d.bin_type)).toEqual(['general']);
});

it('retains same-day black and green collections and rejects unrelated labels',()=>{
  const council='E07000139';
  const dates=['Black','Green lidded'].map(label=>row('2026-12-21',label));
  const data={...input,council,dates};
  expect(mapEvents(data,input.uprn,now,council).map(d=>d.colour)).toEqual(['black','green']);
  const food={...data,dates:[dates[0],row('2026-12-21','Orange lidded caddy')]};
  expect(mapEvents(food,input.uprn,now,council).map(d=>d.bin_type)).toEqual(['general','food']);
  expect(mapEvents({...data,council:'E07000064'},input.uprn,now,'E07000064')).toEqual([]);
});

it('preserves distinct Blackpool containers and drops repeated rows',()=>{
  const council='E06000009';
  const dates=['Paper & Card','Blue bin','Food Caddy','Blue bin'].map(label=>row('2026-12-30',label));
  const visits=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(visits.map(v=>[v.bin_type,v.colour])).toEqual([
    ['recycling','brown'],['recycling','blue'],['food','unknown'],
  ]);
});
it('recognises next dates only in the relevant council vocabulary',()=>{
  for(const [council,label] of [['E06000059','Rubbish'],['E07000065','Rubbish'],['E07000041','Refuse']] as const){
    const dates=[row('2026-12-23',label),row('2027-01-02','Recycling')];
    expect(mapEvents({...input,council,dates},input.uprn,now,council).map(e=>e.bin_type)).toEqual(['general','recycling']);
    expect(mapEvents({...input,council,dates},input.uprn,now,'E06000009')).toEqual([]);
  }
});

it('extends only a unique, uninterrupted two-colour Kirklees match',async()=>{
  const {matchKirkleesCalendar}=await import('../adapters/kirklees');
  const council='E08000034';
  const dates=[row('2026-12-21','Green wheelie bin'),row('2027-01-04','Grey wheelie bin')];
  const direct=mapEvents({...input,council,dates},input.uprn,now,council);
  const result=matchKirkleesCalendar('HD9 7HA',direct,now);
  expect(result.slice(0,2)).toEqual(direct);
  expect(result[2]).toMatchObject({date:'2027-01-11',bin_type:'recycling',dateSource:'calendar'});
  expect(result.slice(2).every(e=>e.dateSource==='calendar')).toBe(true);
  expect(result.some(e=>e.date==='2026-12-28')).toBe(false);
  for(const partial of [direct.slice(0,1),[direct[0],{...direct[1],date:'2027-01-18'}],direct.slice().reverse()])
    expect(matchKirkleesCalendar('HD9 7HA',partial,now)).toEqual(partial);
});

it('keeps grey bins and combined services specific to each council',()=>{
  for(const [council,label,expected] of [
    ['S12000028','Grey Bin',['recycling']],['S12000011','Grey',['general']],
    ['S12000028','Purple Lidded Bin',['glass']],['S12000011','Brown',['food']],
    ['E07000047','Recycling and Food Collection Service',['recycling','food']],
    ['E07000140','Refuse',['general','food']],['E08000025','Rubbish',['general']],
  ] as const){
    const body={...input,council,dates:[row('2026-12-22',label)]};
    expect(mapEvents(body,input.uprn,now,council).map(v=>v.bin_type)).toEqual(expected);
    expect(mapEvents(body,input.uprn,now,'E08000034')).toEqual([]);
  }
});
it('retains deliberate administrative disables',async()=>{
  const {allowsMap}=await import('../map-areas');
  expect(allowsMap('E07000047',null)).toBe(true);
  for(const gss_code of ['E07000047','S12000028','E07000140','E08000025','S12000011']){
    expect(allowsMap(gss_code,{gss_code,active:false,notes:'Disabled for review'})).toBe(false);
  }
});

it('moves only the two announced Fridays for Bridgend and Fife, including on Saturday',()=>{
  for(const [council,label] of [['W06000013','Refuse'],['S12000047','Landfill / Blue Bin']] as const){
    const dates=['2026-12-24','2026-12-25','2026-12-31','2027-01-01','2027-01-08'].map(d=>row(d,label));
    const body={...input,council,dates};
    const results=mapEvents(body,input.uprn,now,council);
    expect(results.map(v=>v.date)).toEqual(['2026-12-24','2026-12-27','2026-12-31','2027-01-03','2027-01-08']);
    expect(results.map(v=>v.dateSource)).toEqual(['council','holiday','council','holiday','council']);
    expect(mapEvents(body,input.uprn,new Date('2026-12-26T13:00Z'),council)).toEqual(results.slice(1));
  }
});
it('keeps Fife brown as one combined visit and preserves the blue landfill service',()=>{
  const council='S12000047';
  const dates=['Food and Garden Waste / Brown Bin','Landfill / Blue Bin'].map(l=>row('2026-12-29',l));
  const rows=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(rows.map(e=>[e.bin_type,e.colour])).toEqual([['food','brown'],['general','blue']]);
  expect(rows[0].notes).toContain('garden waste');
});

it('limits repeated unsuccessful map lookups for five minutes and never tries another property',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockResolvedValueOnce(new Response(null,{status:422}))
    .mockResolvedValueOnce(Response.json(input));
  vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'ZZ9 8XY');
  expect(await lookup()).toBeNull();
  vi.advanceTimersByTime(299999);
  expect(await lookup()).toBeNull();
  expect(call).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect((await lookup())?.collections).toHaveLength(3);
  expect(call).toHaveBeenCalledTimes(2);
  expect(String(call.mock.calls[0][0])).toEqual(String(call.mock.calls[1][0]));
});

it('does not cache a provider handoff, mismatched property or undated cached result as a household miss',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockResolvedValueOnce(Response.json({...input,deeplink:{blocker:'site_down'}}))
    .mockResolvedValueOnce(Response.json({...input,uprn:'12345679'}))
    .mockResolvedValueOnce(Response.json({...input,cached:true,cached_at:null}))
    .mockResolvedValueOnce(Response.json(input));
  vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'ZZ2 8XY');
  await expect(lookup()).rejects.toThrow('Unverified calendar');
  await expect(lookup()).rejects.toThrow('Unverified calendar');
  await expect(lookup()).rejects.toThrow('Stale calendar');
  expect((await lookup())?.collections).toHaveLength(3);
  expect(call).toHaveBeenCalledTimes(4);
});
it('expires a positive result at the seven day source limit even during the local cache hour',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockResolvedValueOnce(Response.json({...input,cached:true,cached_at:'2026-12-11T08:01:00Z'}))
    .mockResolvedValueOnce(Response.json(input));
  vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'ZZ3 8XY');
  expect((await lookup())?.expires_at).toBe('2026-12-18T08:01:00.000Z');
  vi.advanceTimersByTime(60000);
  expect((await lookup())?.cached_at).toBe('2026-12-18T08:01:00.000Z');
  expect(call).toHaveBeenCalledTimes(2);
});
it('shows only the supplied East Devon next visit per service across New Year',async()=>{
  const {allowsMap}=await import('../map-areas');
  const {collectionLabel}=await import('../collection-label');
  const council='E07000040';
  expect(allowsMap(council,null)).toBe(true);
  expect(allowsMap(council,{gss_code:council,active:false,notes:'Disabled for review'})).toBe(false);
  const dates=[row('2026-12-18','Food Caddies'),row('2026-12-18','Recycling Box and Sack'),row('2027-01-05','Refuse')];
  const body={...input,council,dates};
  const visits=mapEvents(body,input.uprn,now,council);
  expect(visits.map(v=>[v.date,collectionLabel(council,v)])).toEqual([
    ['2026-12-18','Food waste'],['2026-12-18','Recycling box and sack'],['2027-01-05','General waste'],
  ]);
  expect(mapEvents(body,input.uprn,new Date('2026-12-19T07:00Z'),council)).toEqual(visits.slice(2));
});
it('uses the East Devon 6am deadline in calendar descriptions',async()=>{
  const {buildCalendar}=await import('../accounts/ics');
  const council='E07000040';
  const collections=mapEvents({...input,council,dates:[row('2027-01-05','Refuse')]},input.uprn,now,council);
  const ics=buildCalendar({code:council,council:'East Devon',collections,uidSeed:'test',siteUrl:'https://example.org',now});
  expect(ics.replace(/\r\n /g,'')).toContain('Put bins out by 6am.');
});

it('preserves all three North West Leicestershire recycling containers beside refuse',async()=>{
  const council='E07000134';
  const {collectionLabel}=await import('../collection-label');
  const dates=['Blue Bag','Red Box','Refuse','Yellow Bag','Red Box'].map(l=>row('2026-12-22',l));
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.map(c=>collectionLabel(council,c))).toEqual(['Blue bag','Red box','General waste','Yellow bag']);
  expect(events.filter(c=>c.bin_type==='recycling')).toHaveLength(3);
  expect(mapEvents({...input,council,dates},input.uprn,now,'E08000028')).toEqual([]);
});
it('uses Sandwell service colours and moves only the two published Fridays to Sunday',async()=>{
  const council='E08000028';
  const dates=[row('2026-12-25','Household Waste (Grey)'),row('2026-12-29','Food Waste (Brown)'),
    row('2027-01-01','Recycling (Blue)'),row('2027-01-03','Recycling (Blue)')];
  const collections=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(collections.map(c=>[c.bin_type,c.date,c.colour])).toEqual([
    ['general','2026-12-27','grey'],['food','2026-12-29','brown'],['recycling','2027-01-03','blue'],
  ]);
  const {buildCalendar}=await import('../accounts/ics');
  expect(buildCalendar({code:council,council:'Sandwell',collections,uidSeed:'test',siteUrl:'https://example.org',now}).replace(/\r\n /g,'')).toContain('Put bins out by 5:30am.');
});
it('preserves map opt-outs for Sandwell and North West Leicestershire',async()=>{
  const {allowsMap}=await import('../map-areas');
  for(const gss_code of ['E08000028','E07000134'])
    expect(allowsMap(gss_code,{gss_code,active:false,notes:'Disabled for review'})).toBe(false);
});

it('offers numbered Lancaster buildings only in the requested postcode',async()=>{
  const place={postcode:'LA1 1SG',gss_code:'E07000121',council_name:'Lancaster',latitude:54.05,longitude:-2.8};
  const choices=await mapPoints(place);
  expect(choices.length).toBeGreaterThan(1);
  expect(choices.every(c=>!c.point&&/^pm-\d{5,12}$/.test(c.uprn)&&/^\d+ [^,]+, LA1 1SG$/.test(c.display))).toBe(true);
  expect(new Set(choices.map(c=>c.display.split(' ')[0])).size).toBe(choices.length);
  expect(await mapPoints({...place,postcode:'LA1 0ZZ'})).toEqual([]);
});
it('requires a Lancaster number, separates cache entries and preserves the recycling colours',async()=>{
  vi.useFakeTimers().setSystemTime(now);
  const area='E07000121';
  const body={...input,council:area,dates:['Domestic Waste','Food Waste','Recycling Red','Recycling Yellow'].map(label=>row('2026-12-23',label))};
  const fetcher=vi.fn(async(url:URL)=>{
    expect(url.searchParams.get('postcode')).toBe('LA1 1SG');
    return Response.json(body);
  });
  vi.stubGlobal('fetch',fetcher);
  for(const n of [undefined,'0','3A'])expect(await mapLookup(input.uprn,'LA1 1SG',area,n)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  for(const n of ['9998','9998','9999']){
    const result=await mapLookup(input.uprn,'LA1 1SG',area,n);
    expect(result?.collections.map(e=>e.notes)).toEqual(['Domestic waste','Food waste','Red recycling','Yellow recycling']);
  }
  expect(fetcher.mock.calls.map(([u])=>u.searchParams.get('house_number'))).toEqual(['9998','9999']);
  expect(mapEvents({...body,dates:[...body.dates,row('2026-12-23','Unknown')]},input.uprn,now,area)).toEqual([]);
});
it('isolates Waverley numbered homes and recycling labels from Lancaster',async()=>{
  const place={postcode:'GU7 1BP',gss_code:'E07000216',council_name:'Waverley',latitude:51.18,longitude:-0.61};
  expect((await mapPoints(place)).length).toBeGreaterThan(1);
  expect(await mapPoints({...place,gss_code:'E07000121'})).toEqual([]);
  const body={...input,council:place.gss_code,dates:[row('2026-12-29','Recycling')]};
  expect(mapEvents(body,input.uprn,now,place.gss_code as 'E07000216')[0].notes).toBe('Recycling');
  expect(mapEvents({...body,council:'E07000121'},input.uprn,now,'E07000121')).toEqual([]);
});
it('keeps joint waste services distinct and garden dates specific to the observed council',async()=>{
  for(const [area,postcode] of [['E07000214','GU15 2SL'],['E07000217','GU21 4UU']] as const){
    const homes=await mapPoints({postcode,gss_code:area,council_name:'Test',latitude:51.3,longitude:-0.6});
    expect(homes.length).toBeGreaterThan(1);
    const dates=['Batteries/small electricals/textiles','Food waste','Recycling','Rubbish'].map(s=>row('2026-12-23',s));
    const data={...input,council:area,dates};
    expect(mapEvents(data,input.uprn,now,area).map(e=>e.bin_type)).toEqual(['other','food','recycling','general']);
    dates.push(row('2026-12-31','Garden'));
    expect(mapEvents(data,input.uprn,now,area).at(-1)?.bin_type).toBe(area==='E07000217'?'garden':undefined);
  }
});

it('preserves coincident Mid Sussex refuse and recycling and the separate garden visit',()=>{
  const area='E07000228';
  const data={...input,council:area,dates:[
    row('2027-01-11','DOMESTIC GARDEN WASTE SERVICE'),
    row('2027-01-18','DOMESTIC FOOD WASTE SERVICE'),
    row('2027-01-18','DOMESTIC RECYCLING WASTE COLLECTION SERVICE'),
    row('2027-01-18','DOMESTIC REFUSE WASTE COLLECTION SERVICE'),
  ]};
  expect(mapEvents(data,input.uprn,now,area).map(c=>c.bin_type)).toEqual(['garden','food','recycling','general']);
});

it('rejects provider calendars with sentinel years instead of displaying centuries-away visits',()=>{
  expect(mapEvents({...input,dates:[...input.dates,row('2650-01-16','Garden Waste')]},input.uprn,now)).toEqual([]);
});
it('requests only the selected Rossendale street and returns matching council food dates',async()=>{
  vi.useFakeTimers().setSystemTime(now);
  const dates='1218 1229 0105 0109 0115 0122 0129 0205 0212 0219 0226 0305 0312 0319 0326'.split(' ').map((cell,i)=>
    row((cell.startsWith('12')?'2026':'2027')+'-'+cell.slice(0,2)+'-'+cell.slice(2),i%2?'Recycling':'General Waste'));
  const area='E07000125';
  const fetcher=vi.fn(async(url:URL)=>{
    expect(url.searchParams.get('address')).toBe('99 Example Road');
    expect(url.searchParams.get('street')).toBe('Example Road');
    return Response.json({...input,council:area,dates});
  });
  vi.stubGlobal('fetch',fetcher);
  expect(await mapLookup(input.uprn,'BB4 6NT',area,'99')).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  expect((await mapLookup(input.uprn,'BB4 6NT',area,'99','Example Road'))?.collections).toHaveLength(30);
});

it('requires four distinct Wigan streams and never projects same-day visits from the next ones',()=>{
  const area='E08000010';
  const dates=[row('2026-12-24','Brown Bin'),row('2026-12-31','Blue Bin'),row('2027-01-08','Black Bin'),row('2027-01-15','Green Bin')];
  const data={...input,council:area,dates};
  const events=mapEvents(data,input.uprn,now,area);
  expect(events.map(v=>[v.bin_type,v.colour])).toEqual([['recycling','brown'],['recycling','blue'],['general','black'],['garden','green']]);
  expect(events[0].date).toBe('2026-12-24');
  expect(mapEvents({...data,dates:[...dates.slice(1),dates[1]]},input.uprn,now,area)).toEqual([]);
});

it('matches Tonbridge and Malling dated services without moving the Saturday holiday visit',async()=>{
  const area='E07000115';
  const place={gss_code:area,postcode:'TN10 4NR',council_name:'Tonbridge and Malling',latitude:51.2,longitude:0.28};
  expect((await mapPoints(place)).length).toBeGreaterThan(1);
  expect(await mapPoints({...place,postcode:'TN15 8JD'})).toEqual([]);
  const data={...input,council:area,dates:[row('2026-12-23','Black domestic waste'),row('2027-01-02','Food waste'),
    row('2027-01-02','Green recycling'),row('2027-01-04','Brown garden waste')]};
  const events=mapEvents(data,input.uprn,now,area);
  expect(events.map(e=>e.bin_type)).toEqual(['general','food','recycling','garden']);
  expect(events.filter(e=>e.date==='2027-01-02')).toHaveLength(2);
  expect(events.every(e=>e.dateSource==='council')).toBe(true);
});

it('keeps Canterbury garden subscription, food and recycling entries on the same date separate',()=>{
  const area='E07000106';
  const dates=['Food','Garden','Recycling'].map(label=>row('2027-01-22',label));
  const visits=mapEvents({...input,council:area,dates},input.uprn,now,area);
  expect(visits.map(v=>v.notes)).toEqual(['Food waste','Garden waste (subscribers)','Recycling']);
  expect(visits.map(c=>collectionLabel(area,c))).toEqual([
    'Food waste','Green bin · Garden waste (subscribers)','Recycling · Red and blue bins or boxes',
  ]);
  const refuse=mapEvents({...input,council:area,dates:[row('2027-01-05','General')]},input.uprn,now,area);
  expect(collectionLabel(area,refuse[0])).toBe('General waste · Black bin or purple sacks');
  expect(collectionLabel('W06000023',refuse[0])).toBe('General waste');
  expect(mapEvents({...input,council:area,dates:[...dates,row('2027-01-22','Blue Bin')]},input.uprn,now,area)).toEqual([]);
});

it('keeps Sunderland festive Mondays and rejects cross-authority labels',()=>{
  const council='E08000024';
  const dates=[row('2026-12-28','Blue Recycling Bin'),row('2027-01-04','Household Green Bin')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.map(e=>[e.date,e.bin_type,e.colour,e.dateSource])).toEqual([
    ['2026-12-28','recycling','blue','council'],['2027-01-04','general','green','council'],
  ]);
  expect(mapEvents({...input,council:'E07000113',dates},input.uprn,now,'E07000113')).toEqual([]);
});

it('attaches Swale food guidance only to explicit visits including holiday Saturdays',()=>{
  const council='E07000113';
  const dates=[row('2026-12-23','Recycling'),row('2027-01-02','Refuse')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.filter(e=>e.dateSource==='council').map(e=>[e.date,e.bin_type,e.colour,e.notes])).toEqual([
    ['2026-12-23','recycling','blue','Blue bin · Recycling'],
    ['2027-01-02','general','green','Green bin · Refuse'],
  ]);
  expect(events.filter(e=>e.dateSource==='calendar').map(e=>[e.date,e.bin_type])).toEqual([
    ['2026-12-23','food'],['2027-01-02','food'],
  ]);
  expect(mapEvents({...input,council,dates:[...dates,row('2026-12-23','unknown')]},input.uprn,now,council)).toEqual([]);
});

it.each(['E07000140','E06000004'] as const)('keeps %s caddy reminders separate from dated visits',council=>{
  const primary=council==='E07000140'?'Refuse':'Waste';
  const dates=[row('2026-12-22',primary),row('2026-12-30','Recycling'),row('2026-12-30','Recycling')];
  if(council==='E07000140')dates.push(row('2027-01-22','Garden'));
  const get=()=>mapEvents({...input,council,dates},input.uprn,now,council).filter(e=>e.bin_type==='food');
  expect(get().map(e=>e.date)).toEqual(council==='E07000140'?['2026-12-22','2026-12-30']:['2026-12-30']);
  expect(get().every(e=>e.dateSource==='calendar' && e.notes?.includes('reminder'))).toBe(true);
  dates.push(row('2026-12-23','Food waste'));
  expect(get()).toMatchObject([{date:'2026-12-23',dateSource:'council'}]);
});

it('preserves Dartford three-service days and irregular holiday gaps',()=>{
  const council='E07000107';
  const dates=['2026-12-22','2026-12-31','2027-01-07','2027-01-13'].flatMap((d,i)=>
    [row(d,'FOOD'),row(d,'REFUSE'),...(i%2===0?[row(d,'RECYCLING')]:[])]);
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events).toHaveLength(10);
  expect(events.filter(e=>e.bin_type==='recycling').map(e=>e.date)).toEqual(['2026-12-22','2027-01-07']);
  expect(events.filter(e=>e.bin_type==='general').map(e=>e.date)).toEqual(['2026-12-22','2026-12-31','2027-01-07','2027-01-13']);
});

it('keeps winter garden service unconfirmed on the Caerphilly error fallback',async()=>{
  const council='W06000018';
  const {allowsMap}=await import('../map-areas');
  const record={active:true,gss_code:council,adapter_type:'custom',notes:null,scrape_status:'error'};
  expect(allowsMap(council,record)).toBe(true);
  expect(allowsMap(council,{...record,scrape_status:'ok'})).toBe(false);
  const dates=['Food & Garden','Recycling','Refuse'].map(label=>row('2026-12-29',label));
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(e=>e.bin_type).sort())
    .toEqual(['food','general','recycling']);
});

it('preserves Gateshead same-day recycling and two different weekend dates',()=>{
  const council='E08000037';
  const dates=[row('2026-12-18','Recycling'),row('2026-12-27','Household Waste'),row('2027-01-02','Recycling')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.map(e=>[e.date,e.bin_type,e.dateSource])).toEqual([
    ['2026-12-18','recycling','council'],['2026-12-27','general','council'],['2027-01-02','recycling','council'],
  ]);
});

it('expands Castle Point sacks without adding garden waste in the three closed weeks',()=>{
  const council='E07000069';
  const dates=['2026-12-24','2027-01-04','2027-01-09','2027-01-15','2027-01-21','2027-01-28'].map((d,i)=>
    row(d,i%2?'Organic and Residual (Food/Garden/non-recyclable (black sack))':'Recycling (Food/Garden/Pink sack/Glass)'));
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events).toHaveLength(18);
  expect(events.filter(e=>e.bin_type==='food')).toHaveLength(6);
  expect(events.filter(e=>e.bin_type==='garden').map(e=>e.date)).toEqual(['2027-01-15','2027-01-21','2027-01-28']);
  expect(events.filter(e=>e.bin_type==='glass').map(e=>e.date)).toEqual(['2026-12-24','2027-01-09','2027-01-21']);
});

it('moves East Ayrshire holiday visits and starts general-day food after the transition week',()=>{
  const council='S12000008';
  const general='General Waste+Food (+food only after transition week)';
  const dates=[row('2026-12-25',general),row('2027-03-19',general),row('2027-03-24','Trolley+Food'),
    row('2027-04-02',general),row('2027-04-09','Paper/Card+Food'),row('2027-03-22','Transition Week')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events[0]).toMatchObject({date:'2026-12-27',dateSource:'holiday',bin_type:'general'});
  expect(events.some(e=>e.date==='2027-03-22')).toBe(false);
  expect(events.filter(e=>e.bin_type==='food').map(e=>e.date)).toEqual(['2027-03-24','2027-04-02','2027-04-09']);
  expect(mapEvents({...input,council,dates:[...dates,row('2027-04-05','Transition Week')]},input.uprn,now,council)).toEqual([]);
});
it('suppresses suspended Stirling brown bins without guessing replacement dates',()=>{
  const council='S12000030';
  const dates=[row('2026-12-23','Plastic, cans and cartons'),row('2026-12-24','Food and Garden'),
    row('2026-12-30','Non-recyclable Waste'),row('2027-01-07','Food and Garden'),row('2027-01-13','Paper & Cardboard')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.map(e=>e.colour)).toEqual(['blue','grey','brown','green']);
  expect(mapEvents({...input,council,dates:[...dates,row('2027-01-01','Paper & Cardboard')]},input.uprn,now,council)).toEqual([]);
});

it('requires complete agreement with the Westminster street schedule and carries over council times',async()=>{
  const {matchServices}=await import('../westminster-check');
  const council='E09000033';
  const dates=[row('2026-12-21','Residential rubbish and commercial waste'),row('2026-12-22','Food Recycling Collection'),
    row('2026-12-22','Recycling Collection'),row('2027-01-04','Residential rubbish and commercial waste')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  const expected=events.slice(0,3).map(e=>({...e,collectionTimes:['08:00–14:00']}));
  expect(matchServices(expected,events,now)).toEqual(expected);
  expect(matchServices(expected,events.slice(1),now)).toEqual([]);
  expect(matchServices(expected,[events[0],events[0],events[2]],now)).toEqual([]);
  expect(matchServices(expected,events.concat({...events[0],date:'2026-12-25'}),now)).toEqual([]);
});

it('keeps Boston paper and mixed recycling separate without inferring missing weeks',async()=>{
  const council='E07000136';
  const dates=[row('2026-12-24','Green Refuse Bin'),row('2026-12-24','Outdoor Food Waste Caddy'),
    row('2026-12-31','Purple/Purple-Lidded Paper/Card Bin'),row('2027-01-14','Blue Recycling Bin'),
    row('2027-01-14','Brown Garden Waste Bin')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events).toHaveLength(5);
  expect(events.filter(e=>e.bin_type==='recycling').map(e=>e.colour)).toEqual(['purple','blue']);
  const {requiresStreet}=await import('../map-codes');
  expect(requiresStreet(council)).toBe(true);
  for(const id of ['E07000228','E07000214','E07000217','E07000216','E07000121','W06000023'])
    expect(requiresStreet(id)).toBe(false);
});

it('links Warrington food only to matching household rounds and published changes',()=>{
  const council='E06000007';
  const dates=[row('2026-12-23','Black Bin'),row('2026-12-31','Blue Bin'),row('2027-01-07','Black Bin'),
    row('2027-01-14','Blue Bin'),row('2027-01-19','Green Bin')];
  const food=(visits:typeof dates)=>mapEvents({...input,council,dates:visits},input.uprn,now,council).filter(e=>e.bin_type==='food');
  expect(food(dates).map(e=>e.date)).toEqual(dates.slice(0,4).map(e=>e.date));
  expect(food(dates).every(e=>e.dateSource==='calendar')).toBe(true);
  expect(food([...dates,row('2027-01-22','Black Bin')])).toEqual([]);
  expect(food([...dates,row('2027-01-07','Food Waste')])).toHaveLength(1);
});
it('offers Warrington numbered matches alongside unnamed points without relabelling nearby postcodes',async()=>{
  const options=await mapPoints({postcode:'WA4 1EB',council_name:'Warrington',gss_code:'E06000007',
    latitude:53.381307,longitude:-2.576199});
  const homes=options.filter(o=>o.display.endsWith(', WA4 1EB'));
  expect(homes).toHaveLength(21);
  expect(new Set(homes.map(o=>o.display)).size).toBe(21);
  expect(options.some(o=>o.display==='Selected property near WA4 1EB')).toBe(true);
});

it('skips Hart Christmas notices but preserves both services on the amended date',()=>{
  const council='E07000089';
  const dates=[row('2026-12-30','Christmas Collection Dates'),row('2026-12-31','Christmas Collection Dates'),
    row('2026-12-31','Food Waste Collection Service'),row('2026-12-31','Recycling Collection Service')];
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(e=>[e.date,e.bin_type])).toEqual([
    ['2026-12-31','food'],['2026-12-31','recycling'],
  ]);
});
it.each([
  ['E07000088','Recycling Waste Collection Service','Domestic Waste Collection Service'],
  ['E06000057','Recycling','General waste'],
  ['E07000135','Recycling','Refuse'],
  ['E07000131','Recycling collection (blue-lidded bin)','Non-recyclable waste bin collection (black bin)'],
] as const)('uses the published recycling and refuse labels in %s',(council,blue,black)=>{
  const dates=[row('2026-12-23',blue),row('2026-12-30',black)];
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(e=>e.bin_type)).toEqual(['recycling','general']);
});

it('keeps separate Breckland garden and shifted January services',()=>{
  const dates=[row('2026-12-31','Garden Waste Service'),row('2027-01-04','Food Waste Collection Service'),row('2027-01-04','Recycling Collection Service'),row('2027-01-09','Refuse Collection Service')];
  const council='E07000143';
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(e=>[e.date,e.bin_type]).sort()).toEqual([
    ['2026-12-31','garden'],['2027-01-04','food'],['2027-01-04','recycling'],['2027-01-09','general'],
  ]);
});

it.each([
  ['E07000131','LE16 9FA'],
  ['E07000089','RG27 9QH'],
  ['E07000088','PO13 9NU'],
  ['E07000135','LE18 4SY'],
  ['E07000143','IP24 2YD'],
  ['E06000057','NE63 9DW'],
] as const)('offers distinct numbered choices only within the matched authority for %s',async(gss_code,postcode)=>{
  const place={gss_code,postcode,council_name:'Test',latitude:52,longitude:-1};
  const choices=await mapPoints(place);
  expect(choices.length).toBeGreaterThan(1);
  expect(new Set(choices.map(x=>x.uprn)).size).toBe(choices.length);
  expect(new Set(choices.map(x=>x.display)).size).toBe(choices.length);
  expect(choices.every(x=>x.postcode===postcode && x.display.endsWith(', '+postcode) && /^pm-\d+$/.test(x.uprn))).toBe(true);
  const other=gss_code==='E07000089'?'E07000088':'E07000089';
  expect((await mapPoints({...place,gss_code:other})).length).toBe(0);
});

it.each([
  ['W06000023','SY21 7TW',52.668201,-3.141271],
  ['E08000023', 'NE33 3GA', 54.991678, -1.41494],
  ['E07000134', 'DE74 2FR', 52.840193, -1.272808],
  ['E08000025', 'B42 2PF', 52.544725, -1.923038],
  ['E08000028', 'B43 5AR', 52.537475, -1.948424],
  ['E07000040', 'EX1 3UX', 50.748697, -3.465238],
  ['E07000041', 'EX2 7PF', 50.712234, -3.470545],
  ['E07000047', 'PL20 7AZ', 50.479006, -4.196527],
  ['E07000139', 'NG34 9WT', 52.981108, -0.291555],
  ['E07000140', 'PE11 3WH', 52.776744, -0.173855],
  ['E06000009', 'FY3 7JJ', 53.834305, -3.021118],
  ['S12000011', 'G76 7JD', 55.787855, -4.279755],
  ['S12000028', 'KA7 4DA', 55.430214, -4.647552],
  ['S12000006', 'DG2 9DZ', 55.069252, -3.628052],
  ['S12000010', 'EH39 5NA', 56.055071, -2.69826],
  ['E06000010', 'HU3 6QU', 53.745869, -0.381257],
  ['E08000034', 'HD9 6JP', 53.602609, -1.79786],
  ['E06000024', 'BS20 8AX', 51.475347, -2.800281],
  ['E07000064', 'TN40 1SX', 50.842826, 0.49139],
  ['E07000065', 'TN22 2BB', 50.976051, 0.092107],
  ['E06000059', 'DT11 7FL', 50.870789, -2.153824],
  ['E06000025', 'BS35 1UL', 51.61135, -2.50985],
  ['W06000013','CF33 6DY',51.528055,-3.674959],
  ['S12000047','KY11 2SG',56.043443,-3.441386],
] as const)('labels postcode matches while preserving the same map points for %s',async(gss_code,postcode,latitude,longitude)=>{
  const place={gss_code,postcode,latitude,longitude,council_name:'Test'};
  const options=await mapPoints(place);
  const labels=options.filter(o=>o.display.endsWith(', '+postcode));
  expect(labels.length).toBeGreaterThan(0);
  expect(new Set(labels.map(x=>x.display)).size).toBe(labels.length);
  expect(options.every(o=>o.point)).toBe(true);
  const unknown=await mapPoints({...place,postcode:'ZZ1 1ZZ'});
  expect(unknown.every(o=>o.display==='Selected property near ZZ1 1ZZ')).toBe(true);
  expect(unknown.every((o,i)=>o.uprn===options[i]?.uprn)).toBe(true);
  expect(unknown.length).toBe(Math.min(250,options.length));
  expect(new Set(options.map(o=>o.uprn)).size).toBe(options.length);
  expect(options.slice(unknown.length).every(o=>o.display.endsWith(', '+postcode) ||
    (o.point?.postcodeMatch && o.display==='Selected property near '+postcode))).toBe(true);
});

it('omits specialist Bridgend entries without losing household dates or accepting unknown services',()=>{
  const council='W06000013';
  const dates=[row('2026-12-24','Recycling'),row('2026-12-31','Absorbent'),row('2026-12-31','Refuse')];
  const read=()=>mapEvents({...input,council,dates},input.uprn,now,council);
  expect(read().map(e=>[e.date,e.bin_type,e.dateSource])).toEqual([
    ['2026-12-24','recycling','council'],['2026-12-24','food','calendar'],['2026-12-31','general','council'],
  ]);
  dates.push(row('2027-01-04','Unknown'));
  expect(read()).toEqual([]);
});

it('keeps Bridgend kerbside guidance with recycling through a holiday move and defers to explicit food dates',()=>{
  const council='W06000013';
  const dates=[row('2026-12-25','Recycling'),row('2026-12-25','Recycling'),row('2027-01-01','Refuse')];
  const food=()=>mapEvents({...input,council,dates},input.uprn,now,council).filter(c=>c.bin_type==='food');
  expect(food()).toEqual([expect.objectContaining({date:'2026-12-27',colour:'brown',dateSource:'calendar'})]);
  expect(collectionLabel(council,food()[0])).toBe('Food caddy (kerbside reminder)');
  dates.push(row('2026-12-28','Food Waste'));
  expect(food()).toEqual([expect.objectContaining({date:'2026-12-28',dateSource:'council'})]);
  expect(collectionLabel(council,food()[0])).toBe('Brown food caddy');
});

it('keeps East Renfrewshire put-out days separate from a confirmed visit and pauses brown bins',()=>{
  const council='S12000011';
  const dates=[row('2026-12-24','Brown'),row('2026-12-25','Brown'),row('2026-12-25','Blue'),
    row('2026-12-26','Blue'),row('2027-01-01','Grey'),row('2027-01-07','Brown'),row('2027-01-08','Brown')];
  const visit=(at:Date)=>mapEvents({...input,council,dates},input.uprn,at,council);
  expect(visit(now).map(v=>[v.date,v.colour,v.dateSource])).toEqual([
    ['2026-12-24','brown','council'],['2026-12-26','blue','holiday'],
    ['2027-01-02','grey','holiday'],['2027-01-08','brown','council'],
  ]);
  expect(visit(new Date('2026-12-26T11:00Z'))[0].notes).toContain('Put out from 7am');
  expect(visit(new Date('2027-01-03T11:00Z'))[0].date).toBe('2027-01-08');
});

it.each([
  ['E07000064','garden','garden'],
  ['E07000065','Garden','garden'],
  ['E07000040','Green Waste','garden'],
  ['E08000025','Mixed recycling','recycling'],
  ['E08000025','Food','food'],
] as const)('accepts the observed %s service %s only in its own mapping',(council,label,expected)=>{
  const dates=[row('2026-12-28',label)];
  expect(mapEvents({...input,council,dates},input.uprn,now,council).map(x=>x.bin_type)).toEqual([expected]);
  expect(mapEvents({...input,dates},input.uprn,now)).toEqual([]);
  dates.push(row('2026-12-29','Unrecognised'));
  expect(mapEvents({...input,council,dates},input.uprn,now,council)).toEqual([]);
});

it.each([
  ['E07000171','DN22 7RD','Black Glass Recycling Bin','glass'],
] as const)('offers postcode-specific homes and keeps dated %s services separate from estimates',async(council,postcode,label,service)=>{
  const opts=await mapPoints({gss_code:council,postcode,council_name:'Test',latitude:52,longitude:-1});
  expect(opts.length).toBeGreaterThan(1);
  expect(opts.every(x=>x.display.endsWith(', '+postcode))).toBe(true);
  const dates=[row('2027-01-27',label)];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.map(x=>[x.date,x.bin_type,x.dateSource])).toEqual([['2027-01-27',service,'council']]);
});

it.each([
  ['E07000221','WR11 8AF',52.159825,-1.887503,34,'Food waste','food'],
  ['E06000037','RG14 2BB',51.405364,-1.309358,75,'FoodWaste','food'],
  ['W06000024','CF48 2LF',51.772859,-3.399253,72,'Household Waste','general'],
  ['W06000004','LL18 6LN',53.305342,-3.416598,49,'garden','garden'],
  ['E09000013','SW6 5ED',51.475256,-0.210435,34,'Waste','general'],
] as const)('keeps listed homes alongside nearby pins in %s',async(council,postcode,latitude,longitude,count,label,service)=>{
  const opts=await mapPoints({gss_code:council,postcode,council_name:'Test',latitude,longitude});
  expect(opts.filter(x=>x.display.endsWith(', '+postcode))).toHaveLength(count);
  expect(opts.every(x=>x.point)).toBe(true);
  expect(opts.length).toBeGreaterThan(count);
  expect(await mapLookup(input.uprn,postcode,council,'10','Example Street')).toBeNull();
  const events=(name:string)=>mapEvents({...input,council,dates:[row('2027-01-27',name)]},input.uprn,now,council);
  expect(events(label)).toMatchObject([{date:'2027-01-27',bin_type:service,dateSource:'council'}]);
  expect(events('Unknown')).toEqual([]);
});
it('offers pins without inventing an address in Merthyr',async()=>{
  const opts=await mapPoints({gss_code:'W06000024',postcode:'CF48 1AF',latitude:51.742726,longitude:-3.383505,council_name:'Test'});
  expect(opts).toHaveLength(250);
  expect(opts.every(x=>x.point && x.display==='Selected property near CF48 1AF')).toBe(true);
});

it('moves the two festive Fridays and skips suspended Merthyr garden visits',()=>{
  const council='W06000024';
  const dates=[row('2026-12-25','Household Waste'),row('2027-01-01','Recycling'),
    row('2027-03-28','Garden Waste'),row('2027-03-29','Garden Waste')];
  expect(mapEvents({...input,council,dates},input.uprn,now,council)
    .map(e=>[e.date,e.bin_type,e.dateSource])).toEqual([
    ['2026-12-27','general','holiday'],['2027-01-03','recycling','holiday'],
    ['2027-03-29','garden','council']]);
});
it('keeps Stratford services together and excludes garden dates during the festive suspension',()=>{
  const council='E07000221';
  const dates=['2026-12-21','2026-12-28','2027-01-08','2027-01-09'].map(day=>row(day,'Garden waste'));
  dates.push(row('2026-12-21','Refuse'),row('2026-12-21','Recycling'),row('2026-12-21','Food waste'),
    row('2027-01-08','Recycling'));
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(events.filter(x=>x.date==='2026-12-21').map(x=>x.bin_type).sort()).toEqual(['food','garden','general','recycling']);
  expect(events.filter(x=>x.bin_type==='garden').map(x=>[x.date,x.notes])).toEqual([
    ['2026-12-21','Garden waste (permit holders)'],['2027-01-09','Garden waste (permit holders)']]);
  expect(events).toHaveLength(6);
});

it('preserves separate blue bag and bin entries and leaves missing services out',()=>{
  const events=(council:'E07000193'|'E06000004',labels:string[])=>mapEvents({
    ...input,council,dates:labels.map(l=>row('2026-12-28',l)),
  },input.uprn,now,council);
  expect(events('E07000193',['Blue Bag','Blue Bin','Weekly Food Waste','Blue Bag'])
    .map(x=>x.notes).sort()).toEqual(['Blue bag','Blue bin','Food waste']);
  expect(events('E06000004',['Waste','Recycling']).filter(e=>e.dateSource==='council').map(x=>x.bin_type).sort()).toEqual(['general','recycling']);
});

it('excludes the isolated Welshpool tag absent from the council picker',async()=>{
  const place={postcode:'SY21 7TG',gss_code:'W06000023',council_name:'Powys',latitude:52.666433,longitude:-3.143798};
  const homes=await mapPoints(place);
  const nearby=await mapPoints({...place,postcode:'ZZ1 1ZZ'});
  expect(nearby).toHaveLength(250);
  expect(homes.slice(0,250).map(h=>h.uprn)).toEqual(nearby.map(h=>h.uprn));
  // 31 existing labels and two directory matches confirmed in the council picker.
  expect(homes.filter(h=>h.display.endsWith(', '+place.postcode))).toHaveLength(33);
  expect(homes).toHaveLength(250);
  expect(new Set(homes.map(h=>h.uprn)).size).toBe(homes.length);
});

it('keeps corroborating same-street labels outside the nearest 250 in Hull',async()=>{
  const points=await mapPoints({postcode:'HU3 6QU',gss_code:'E06000010',council_name:'Hull',latitude:53.745869,longitude:-0.381257});
  expect(points).toHaveLength(273);
  expect(points.slice(250,267).every(p=>p.display.endsWith(', HU3 6QU'))).toBe(true);
  expect(points.slice(267).every(p=>p.point?.postcodeMatch && p.display==='Selected property near HU3 6QU')).toBe(true);
});

it.each([
  ['SY21 7RL','W06000023',25,52.666863,-3.142035],
  ['CF31 4AX','W06000013',7,51.506531,-3.582727],
  ['LL15 2NQ','W06000004',32,53.061523,-3.371381],
  ['CF48 1HZ','W06000024',47,51.75296,-3.410576],
  ['CF83 2SB','W06000018',38,51.578505,-3.233601],
] as const)('keeps unique Welsh building labels scoped to %s',async(postcode,gss_code,count,latitude,longitude)=>{
  const options=await mapPoints({postcode,gss_code,council_name:'Test',latitude,longitude});
  const named=options.filter(o=>o.display.endsWith(', '+postcode));
  expect(named).toHaveLength(count);
  expect(new Set(named.map(o=>o.uprn)).size).toBe(count);
  expect(new Set(named.map(o=>o.display)).size).toBe(count);
});

it('keeps Denbighshire household dates when a specialist round is present',()=>{
  const council='W06000004';
  const dates=['food','garden','recycling','refuse'].map(label=>row('2026-12-19',label));
  const parse=(extra:string)=>mapEvents({...input,council,dates:[...dates,row('2026-12-21',extra)]},input.uprn,now,council);
  expect(parse('ahp').map(c=>c.bin_type).sort()).toEqual(['food','garden','general','recycling']);
  expect(parse('unknown')).toEqual([]);
  expect(mapEvents({...input,council,dates:[row('2026-12-21','AHP')]},input.uprn,now,council)).toEqual([]);
});

it.each([
  ['FY4 5DY','E06000009',9,53.776603,-3.016501],
  ['TN33 0BD','E07000064',29,50.916017,0.49578],
  ['PE11 3HX','E07000140',67,52.782378,-0.168415],
] as const)('keeps unique English building labels scoped to %s',async(postcode,gss_code,count,latitude,longitude)=>{
  const options=await mapPoints({postcode,gss_code,council_name:'Test',latitude,longitude});
  const named=options.filter(o=>o.display.endsWith(', '+postcode));
  expect(named).toHaveLength(count);
  expect(new Set(named.map(o=>o.uprn)).size).toBe(count);
  expect(new Set(named.map(o=>o.display)).size).toBe(count);
});

it('leaves mismatched Rother labels off the map even when the references match',async()=>{
  const options=await mapPoints({postcode:'TN35 4NP',gss_code:'E07000064',council_name:'Rother',latitude:50.895072,longitude:0.598677});
  expect(options.length).toBeGreaterThan(0);
  expect(options.some(o=>o.display.endsWith(', TN35 4NP'))).toBe(false);
});

it('keeps both Blackpool presentation options when the calendar cannot identify the container',async()=>{
  const council='E06000009';
  const {collectionLabel}=await import('../collection-label');
  const dates=[row('2026-12-23','Grey bin or Red sack'),row('2026-12-23','Food Caddy')];
  const visits=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(visits.map(v=>[v.bin_type,v.colour,collectionLabel(council,v)])).toEqual([
    ['general','unknown','General waste (grey bin or red sack)'],['food','unknown','Food caddy'],
  ]);
});

it.each([
  ['PE21 7RF','E07000136',22,52.965744,-0.024678],
  ['PE21 7FU','E07000136',4,52.954970,-0.038106],
  ['PE21 7FY','E07000136',6,52.955091,-0.037267],
  ['PE21 7NR','E07000136',13,52.956308,-0.036348],
  ['PE21 7NJ','E07000136',18,52.957022,-0.032802],
  ['NG34 7PA','E07000139',5,52.994215,-0.41827],
  ['S80 1NA','E07000171',89,53.302119,-1.130842],
] as const)('keeps unique East Midlands building labels scoped to %s',async(postcode,gss_code,count,latitude,longitude)=>{
  const options=await mapPoints({postcode,gss_code,council_name:'Test',latitude,longitude});
  const named=options.filter(o=>o.display.endsWith(', '+postcode));
  expect(named).toHaveLength(count);
  expect(new Set(named.map(o=>o.uprn)).size).toBe(count);
  expect(new Set(named.map(o=>o.display)).size).toBe(count);
});

it('retains Stratford’s shifted Monday services without moving them twice or filling gaps',()=>{
  const council='E07000221';
  const dates=[
    row('2026-12-21','Food waste'),row('2026-12-21','Recycling'),row('2026-12-21','Refuse'),
    row('2026-12-21','Garden waste'),row('2026-12-29','Food waste'),
    row('2027-01-05','Food waste'),row('2027-01-05','Recycling'),
    row('2027-01-11','Food waste'),row('2027-01-11','Refuse'),
  ];
  const events=mapEvents({...input,council,dates},input.uprn,new Date('2026-12-28T12:00Z'),council);
  expect(events.map(e=>[e.date,e.bin_type,e.dateSource]).sort()).toEqual([
    ['2026-12-29','food','council'],
    ['2027-01-05','food','council'],['2027-01-05','recycling','council'],
    ['2027-01-11','food','council'],['2027-01-11','general','council'],
  ]);
});

it.each([
  ['2026-12-25','2026-12-24','2026-12-26','2026-12-27'],
  ['2027-01-01','2026-12-31','2027-01-02','2027-01-03'],
])('uses separate South Ayrshire dates for each service on %s',(friday,thursday,saturday,sunday)=>{
  const council='S12000028';
  const dates=['Green/Green Lidded Bin','Food Waste Caddy','Brown Bin','Blue/Blue Lidded Bin','Grey Bin','Purple Lidded Bin'].map(label=>row(friday,label));
  const read=(day=now)=>mapEvents({...input,council,dates},input.uprn,day,council);
  const visits=read();
  expect(visits.map(c=>[c.date,c.colour])).toEqual([
    [thursday,'brown'],[saturday,'green'],[saturday,'unknown'],[sunday,'blue'],[sunday,'grey'],[sunday,'purple'],
  ]);
  expect(visits.every(c=>c.dateSource==='holiday')).toBe(true);
  expect(visits[2].notes).toContain('5:45am for weekend collection');
  expect(read(new Date(friday+'T10:00Z'))).toEqual(visits.slice(1));
  dates.push(row(saturday,'Food Waste Caddy'));
  expect(read()).toEqual(visits);
  dates.push(row('2027-01-08','Green/Green Lidded Bin'));
  expect(read().at(-1)).toMatchObject({date:'2027-01-08',dateSource:'council'});
});

it('offers distinct Pendle homes for BB12 9DA without crossing council boundaries',async()=>{
  const place={postcode:'BB12 9DA',gss_code:'E07000122',council_name:'Pendle',latitude:53.824318,longitude:-2.296376};
  const homes=await mapPoints(place);
  expect(homes.length).toBeGreaterThanOrEqual(11);
  expect(new Set(homes.map(h=>h.uprn)).size).toBe(homes.length);
  expect(new Set(homes.map(h=>h.display)).size).toBe(homes.length);
  expect(homes.every(h=>h.display.endsWith(', BB12 9DA'))).toBe(true);
  expect(await mapPoints({...place,gss_code:'E07000125'})).toEqual([]);
});

it('keeps Mid Sussex reported holiday dates and filters only the paused garden service',()=>{
  const area='E07000228';
  const dates=['2026-12-23','2026-12-24','2027-01-07','2027-01-08'].map(d=>row(d,'DOMESTIC GARDEN WASTE SERVICE'));
  dates.push(row('2026-12-29','DOMESTIC REFUSE WASTE COLLECTION SERVICE'),row('2027-01-05','DOMESTIC FOOD WASTE SERVICE'));
  expect(mapEvents({...input,council:area,dates},input.uprn,now,area).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-23','garden'],['2026-12-29','general'],['2027-01-05','food'],['2027-01-08','garden'],
  ]);
});

import {merthyrFood} from '../merthyr-food';
it('only offers Merthyr reminders on listed recycling dates, including holiday moves',()=>{
  const council='W06000024';
  const dates=[row('2026-12-25','Household Waste'),row('2027-01-01','Recycling')];
  const events=mapEvents({...input,council,dates},input.uprn,now,council);
  const copy=structuredClone(events);
  expect(merthyrFood([...events,...events],'2026-12-19')).toMatchObject([
    {date:'2027-01-03',bin_type:'food',dateSource:'estimate',notes:'Food caddy (reminder)'},
  ]);
  expect(events).toEqual(copy);
  expect(merthyrFood(events,'2027-01-04')).toEqual([]);
  dates.push(row('2027-01-08','Food waste'));
  const withFood=mapEvents({...input,council,dates},input.uprn,now,council);
  expect(withFood.some(e=>e.bin_type==='food')).toBe(true);
  expect(merthyrFood(withFood,'2026-12-19')).toEqual([]);
});

it('distinguishes an empty matched handoff without following or caching a link',async()=>{
  const council='E07000136';
  const reply={council,uprn:input.uprn,dates:[],deeplink:{url:'https://example.org/ignored'}};
  const call=vi.fn()
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(Response.json({...reply,uprn:'99999999'}))
    .mockResolvedValueOnce(Response.json({...reply,council:'W06000023'}))
    .mockResolvedValueOnce(Response.json({...reply,dates:[row('2026-12-25','Green Refuse Bin')]}))
    .mockResolvedValueOnce(Response.json({...reply,deeplink:null,dates:[row('2026-12-25','Green Refuse Bin')]}));
  vi.useFakeTimers();vi.setSystemTime(now);vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'PE20 2BU',council,'10','Example Street');
  await expect(lookup()).rejects.toThrow('No dates in provider handoff');
  vi.advanceTimersByTime(59999);
  await expect(lookup()).rejects.toThrow('No dates in provider handoff');
  expect(call).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  for(let i=0;i<3;i++)await expect(lookup()).rejects.toThrow('Unverified calendar');
  expect((await lookup())?.collections[0].date).toBe('2026-12-28');
  expect(call).toHaveBeenCalledTimes(5);
  expect(call.mock.calls.every(([url])=>new URL(url).hostname==='ukbinday.co.uk')).toBe(true);
});

it('keeps a provider snapshot and retrieval time separate on repeated map hits',async()=>{
  vi.useFakeTimers().setSystemTime(now);
  const cached_at='2026-12-18T04:30:00.000Z';
  const call=vi.fn().mockResolvedValueOnce(Response.json({...input,cached:true,cached_at}));
  vi.stubGlobal('fetch',call);
  const lookup=()=>mapLookup(input.uprn,'ZZ3 8XA');
  const first=await lookup();
  expect(first).toMatchObject({cached_at,retrieved_at:now.toISOString(),expires_at:'2026-12-18T09:00:00.000Z'});
  vi.advanceTimersByTime(50*60000);
  expect(await lookup()).toEqual(first);
  expect(call).toHaveBeenCalledTimes(1);
});

it.each([
  ['S12000006','DG9 8SW',54.896909,-4.952396,3],
  ['S12000010','EH39 5HT',56.055221,-2.789625,21],
  ['S12000028','KA7 4XG',55.429326,-4.620352,14],
  ['S12000047','KY11 2RW',56.037372,-3.422445,48],
  ['S12000047','KY11 2LH',56.041084,-3.408263,48],
  ['S12000011','G76 0BB',55.737934,-4.281907,10],
  ['S12000011','G76 0BG',55.738869,-4.279955,2],
  ['S12000011','G76 7XD',55.783573,-4.293460,50],
  ['S12000011','G77 5QN',55.774643,-4.325799,38],
  ['S12000011','G78 3RD',55.788309,-4.421395,17],
  ['S12000011','G44 3SW',55.804109,-4.273205,39],
  ['S12000011','G46 7BU',55.804740,-4.310216,35],
] as const)('adds numbered Scottish choices only on matching points in %s at %s',async(gss_code,postcode,latitude,longitude,count)=>{
  const place={postcode,latitude,longitude,gss_code,council_name:'Test'};
  const points=await mapPoints(place);
  const labelled=points.filter(o=>o.display.endsWith(', '+postcode));
  expect(labelled).toHaveLength(count);
  expect(new Set(labelled.map(o=>o.display)).size).toBe(count);
  expect(labelled.every(o=>o.point?.postcodeMatch && !o.point.distant)).toBe(true);
  const near=await mapPoints({...place,postcode:'ZZ1 1ZZ'});
  expect(near.every(o=>o.display==='Selected property near ZZ1 1ZZ')).toBe(true);
});


it.each([
  ['NE16 4AH',10,54.945855,-1.684338],
  ['NE16 5LL',2,54.923632,-1.673995],
  ['NE16 5LP',2,54.922943,-1.675093],
  ['NE17 7HA',2,54.911796,-1.814613],
  ['NE8 1RH',2,54.956685,-1.607550],
  ['NE9 7BL',29,54.922417,-1.571608],
  ['NE8 1RP',14,54.954021,-1.606109],
  ['NE16 4HD',11,54.945635,-1.669072],
  ['NE21 4JS',13,54.965937,-1.723807],
] as const)('keeps Gateshead numbers and corrected addresses unique in %s',async(postcode,count,latitude,longitude)=>{
  const options=await mapPoints({postcode,gss_code:'E08000037',council_name:'Gateshead',latitude,longitude});
  expect(options).toHaveLength(count);
  expect(new Set(options.map(o=>o.uprn)).size).toBe(count);
  expect(new Set(options.map(o=>o.display)).size).toBe(count);
  expect(options.every(o=>!o.postcodeConflict && o.display.endsWith(', '+postcode))).toBe(true);
});

it('retains the warning on the disputed Gateshead postcode',async()=>{
  const options=await mapPoints({postcode:'NE8 4QB',gss_code:'E08000037',council_name:'Gateshead',latitude:54.95,longitude:-1.6});
  expect(options).toHaveLength(1);
  expect(options[0].postcodeConflict).toBe(true);
});

it('keeps link-only cooldowns local to one selection and never prolongs them on a hit',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const id='12345001',other='12345002';
  const call=vi.fn()
    .mockResolvedValueOnce(Response.json({council:input.council,uprn:id,dates:[],deeplink:'ignored'}))
    .mockResolvedValueOnce(Response.json({...input,uprn:other}))
    .mockResolvedValueOnce(Response.json({...input,uprn:id}));
  vi.stubGlobal('fetch',call);
  const lookup=(key=id)=>mapLookup(key,'ZZ9 7XY');
  const pair=await Promise.allSettled([lookup(),lookup()]);
  expect(pair.map(r=>r.status==='rejected' && r.reason.message)).toEqual(Array(2).fill('No dates in provider handoff'));
  expect((await lookup(other))?.collections).toHaveLength(3);
  vi.advanceTimersByTime(45000);
  await expect(lookup()).rejects.toThrow('No dates in provider handoff');
  expect(call).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(15000);
  expect((await lookup())?.collections).toHaveLength(3);
  expect(call).toHaveBeenCalledTimes(3);
});
