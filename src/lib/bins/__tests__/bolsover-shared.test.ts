import {it,expect,vi} from 'vitest';
import {fetchSchedule} from '../client';
import {mapLookup} from '../uk-bin-day';

const area='E07000033',id='12345678',postcode='ZZ1 1ZZ';
it('uses one household response for shared dates and each compatible printed calendar',async()=>{
  const start=Date.parse('2026-12-19T10:00Z');
  vi.useFakeTimers().setSystemTime(start);
  const dates=['2026-12-25','2027-01-01','2027-01-08','2027-01-15'].map((date,i)=>({
    date,type:{label:i%2?'Black Bin':'Burgundy Bin'},
  }));
  const get=vi.fn(async()=>Response.json({council:area,uprn:id,dates}));
  vi.stubGlobal('fetch',get);
  try{
    const read=(zone:'A'|'B'|'shared',pc=postcode)=>mapLookup(id,pc,area,undefined,undefined,zone);
    const shared=await read('shared');
    expect(shared?.collections.map(c=>c.bin_type)).toEqual(['food','food','general']);
    vi.setSystemTime(start+60000);
    const a=await read('A'),b=await read('B');
    expect(a?.collections.find(c=>c.bin_type==='recycling')?.date).toBe('2026-12-31');
    expect(b?.collections.find(c=>c.bin_type==='recycling')?.date).toBe('2026-12-24');
    expect(shared?.printed).toEqual({A:a?.collections,B:b?.collections});
    expect(b?.retrieved_at).toBe(shared?.retrieved_at);
    expect(a?.expires_at).toBe(shared?.expires_at);
    expect(get).toHaveBeenCalledTimes(1);
    await read('B','ZZ2 1ZZ');
    expect(get).toHaveBeenCalledTimes(2);
    vi.setSystemTime(start+3600001);
    await read('B');
    expect(get).toHaveBeenCalledTimes(3);
  }finally{vi.unstubAllGlobals();vi.useRealTimers();}
});
it('offers a choice only when shared dates are missing, never after a pause',async()=>{
  const home={postcode,uprn:'pm-'+id,display:'Example'};
  const lookup=(zone:'A'|'shared',status:number,code:string)=>fetchSchedule(area,home,
    async()=>Response.json({code},{status}),false,zone);
  expect(await lookup('shared',404,'map_no_dates')).toMatchObject({kind:'error',error:{noSharedDates:true}});
  for(const result of [await lookup('A',404,'map_no_dates'),await lookup('shared',429,'map_unavailable')]){
    expect(result).toMatchObject({kind:'error'});
    expect(result).not.toHaveProperty('error.noSharedDates');
  }
});

it('switches validated calendars locally without mixing copies or extending their life',async()=>{
  const {selectBolsoverCalendar,bolsoverVisits}=await import('../bolsover');
  const home={display:'Example',postcode,uprn:'pm-'+id};
  const dates=['2026-12-25','2027-01-01','2027-01-08','2027-01-15'].map((date,i)=>({
    date,bin_type:i%2?'general' as const:'recycling' as const,colour:i%2?'black':'burgundy',frequency:'unknown' as const,
  }));
  const visits=(zone:string)=>bolsoverVisits(dates,'2026-12-19',zone);
  const reply={gss_code:area,uprn:home.uprn,address:home.display,postcode,council:'Bolsover',bolsoverCalendar:'shared',
    collections:visits('shared'),printed:{A:visits('A'),B:visits('B')},
    cached_at:'2026-12-18T12:00Z',retrieved_at:'2026-12-19T23:30Z',expires_at:'2026-12-20T00:30Z'};
  const result=await fetchSchedule(area,home,async()=>Response.json(reply),false,'shared');
  if(result.kind!=='schedule'||!result.printed)throw Error('Missing alternatives');
  expect(result.schedule).not.toHaveProperty('printed');
  const source={shared:result.schedule,printed:result.printed};
  const now=new Date('2026-12-19T23:45Z');
  for(const zone of ['A','B','shared'] as const){
    const chosen=selectBolsoverCalendar(source,home,zone,now);
    expect(chosen).toEqual({...result.schedule,bolsoverCalendar:zone,collections:visits(zone)});
  }
  expect(result.schedule.collections).toEqual(visits('shared'));
  for(const change of [{postcode:'ZZ2 1ZZ'},{display:'Other'},{uprn:'pm-87654321'}])
    expect(selectBolsoverCalendar(source,{...home,...change},'A',now)).toBeNull();
  for(const change of [{stale:true},{expires_at:now.toISOString()},{gss_code:'other'}])
    expect(selectBolsoverCalendar({...source,shared:{...source.shared,...change}},home,'A',now)).toBeNull();
  expect(selectBolsoverCalendar(source,home,'B',new Date('2026-12-20T00:01Z'))).toBeNull();
  for(const printed of [{},{B:visits('B').slice(2)}])
    expect(selectBolsoverCalendar({...source,printed},home,'B',now)).toBeNull();
});
