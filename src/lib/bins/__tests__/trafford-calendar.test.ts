import {traffordFood} from '../trafford-food';
import {it,afterEach,expect,vi} from 'vitest';
import {traffordDates,withTraffordCalendar} from '../trafford-calendar';
import {mapEvents} from '../uk-bin-day';
import {fetchSchedule} from '../client';
import type {BinCollection,BinSchedule} from '../types';

const now=new Date('2026-12-18T11:00Z');
const code='E08000009';
const uprn='12345678';
const row=(date:string,colour:string)=>({date,type:{label:colour+' bin'}});
function visits(...dates:ReturnType<typeof row>[]){
  return mapEvents({council:code,uprn,dates},uprn,now,code);
}
const weekday=(date:string):BinCollection=>({date,frequency:'weekly',colour:'unknown',bin_type:'other'});
const schedule:BinSchedule={gss_code:code,postcode:'M33 2TG',uprn,address:'Test',council:'Trafford',
  cached_at:now.toISOString(),expires_at:now.toISOString(),collections:[weekday('2026-12-23')]};

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('distinguishes mixed recycling from paper and refuses off-round dates',()=>{
  const rows=visits(row('2026-12-23','Grey'),row('2026-12-30','Blue'),row('2027-01-13','Black'));
  expect(traffordDates(schedule.collections,rows,now).map(c=>[c.bin_type,c.colour])).toEqual([
    ['general','grey'],['recycling','blue'],['recycling','black']]);
  expect(traffordDates([weekday('2026-12-24')],rows,now)).toEqual([]);
  expect(traffordDates([...schedule.collections,weekday('2026-12-24')],rows,now)).toEqual([]);
  expect(visits(row('2026-12-23','Purple'))).toEqual([]);
});
it('handles original and already adjusted Friday events exactly once, including after Christmas',()=>{
  const friday=[weekday('2026-12-25')];
  const rows=visits(row('2026-12-25','Grey'),row('2026-12-29','Grey'),row('2027-01-01','Blue'));
  expect(traffordDates(friday,rows,new Date('2026-12-27T11:00Z')).map(c=>c.date))
    .toEqual(['2026-12-29','2027-01-03']);
  expect(traffordDates(friday,visits(row('2026-12-25','Black')),now)).toEqual([]);
});
it('retains weekday estimates on mismatch or outage without sending address labels',async()=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const call=vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(Response.json({
    council:code,uprn,dates:[row('2026-12-23','Grey')],
  }));
  vi.stubGlobal('fetch',call);
  expect(await withTraffordCalendar(schedule,'M33 2AR')).toBe(schedule);
  expect(call).not.toHaveBeenCalled();
  expect(await withTraffordCalendar(schedule,'M332TG')).toBe(schedule);
  const calendar=await withTraffordCalendar(schedule,'M332TG');
  expect(calendar.provider).toBe('uk-bin-day');
  expect(calendar.collections[0].dateSource).toBe('calendar');
  expect(JSON.stringify(call.mock.calls)).not.toContain('Test');
  expect(await withTraffordCalendar(schedule,'M332TG')).toEqual(calendar);
  expect(call).toHaveBeenCalledTimes(2);
});
it('sends the calendar flag only for an explicit Trafford request',async()=>{
  const call=vi.fn().mockImplementation(async()=>Response.json(schedule));
  const address={display:'Test',uprn,postcode:schedule.postcode};
  await fetchSchedule(code,address,call);
  await fetchSchedule('E08000028',address,call,true);
  await fetchSchedule(code,address,call,true);
  expect(call.mock.calls.map(c=>JSON.parse(c[1].body).includeCalendar)).toEqual([undefined,undefined,true]);
});
it('omits closed days when the council supplies a weekday without a bin type',async()=>{
  const {upcomingWeekdays}=await import('../adapters/trafford');
  const {scheduleDates}=await import('../collection-time');
  const {collectionLabel}=await import('../collection-label');
  expect(upcomingWeekdays('Friday',3,now)).toEqual(['2026-12-18','2027-01-08','2027-01-15']);
  expect(upcomingWeekdays('Sunday',1,new Date('2027-06-06T23:30:00Z'))).toEqual(['2027-06-13']);
  const rows=scheduleDates(code,['2026-12-25','2027-01-01','2027-01-08'].map(weekday)).collections;
  expect(rows.map(c=>c.date)).toEqual(['2027-01-08']);
  expect(collectionLabel(code,rows[0])).toBe('Bin type unknown (estimated)');
});

it('keeps the holiday green reminder separate from shifted grey or blue collections',()=>{
  const dates=traffordDates([weekday('2027-01-08')],visits(
    row('2026-12-25','Grey'),row('2027-01-01','Blue'),row('2027-01-08','Grey')),now);
  expect(traffordFood(dates,'2026-12-26','bin').map(r=>[r.date,r.dateSource])).toEqual([
    ['2026-12-28','holiday'],['2027-01-08','estimate']]);
  expect(traffordFood(dates,'2026-12-29','bin').map(r=>r.date)).toEqual(['2027-01-08']);
  expect(dates.map(c=>c.date)).toEqual(['2026-12-29','2027-01-03','2027-01-08']);
});

it('uses only listed weekly days for green reminders, excluding the pause and ambiguous rounds',()=>{
  const rows=['2026-12-23','2026-12-23','2026-12-30','2027-01-06'].map(weekday);
  expect(traffordFood(rows,'2026-12-18','bin').map(r=>r.date)).toEqual(['2026-12-23','2027-01-06']);
  expect(traffordFood([weekday('2026-12-28')],'2026-12-18','bin')).toEqual([]);
  expect(traffordFood([...rows,weekday('2027-01-08')],'2026-12-18','bin')).toEqual([]);
  expect(traffordFood([...rows,{...rows[0],bin_type:'food'}],'2026-12-18','bin')).toEqual([]);
  expect(traffordFood([{...weekday('2026-12-29'),dateSource:'holiday'}],'2026-12-18','bin')).toEqual([]);
});

it('reuses only an exact Trafford postcode selection and recomputes weekdays across Christmas',async()=>{
  const {cachedTraffordDates,lookupAddresses}=await import('../adapters/trafford');
  const props=['Friday','Wednesday','Sunday','Friday'].map((day,i)=>({
    Id:String(10000000+i),Address:'Example '+i,
    Collections:(i===3?[day,'Thursday']:[day]).map(CollectionDay=>({CollectionDay})),
  }));
  const html='collectionData = JSON.parse('+JSON.stringify(JSON.stringify(props))+')';
  const call=vi.fn().mockResolvedValue(new Response(html));
  vi.stubGlobal('fetch',call);
  const rows=await lookupAddresses('M41 7BH');
  expect(rows.map(r=>r.traffordWeekday)).toEqual(['friday','wednesday',null,null]);
  const selected={...rows[0],traffordWeekday:'tuesday'};
  const time=new Date('2026-12-19');
  expect(cachedTraffordDates(rows,selected,time)?.map(c=>c.date)).toEqual(['2027-01-08','2027-01-15','2027-01-22','2027-01-29']);
  expect(cachedTraffordDates(rows,rows[1],time)?.[0].date).toBe('2026-12-23');
  for(const bad of [rows[2],rows[3],{...selected,display:'Elsewhere'},{...selected,postcode:'M33 2TG'}])
    expect(cachedTraffordDates(rows,bad,time)).toBeNull();
  for(const bad of [null,[],[...rows,rows[0]],[{...selected,traffordWeekday:undefined}]])
    expect(cachedTraffordDates(bad,selected,time)).toBeNull();
  expect(call).toHaveBeenCalledTimes(1);
});

it('withholds the extra blue entry only on the corroborated Friday holiday sequence',async()=>{
  const time=new Date('2026-12-19T10:00Z');
  vi.useFakeTimers();vi.setSystemTime(time);
  const friday=[weekday('2027-01-08')];
  const extra=row('2026-12-28','Blue');
  const shifts=[row('2026-12-29','Grey'),row('2027-01-03','Blue'),row('2027-01-08','Grey')];
  const dates=[extra,...shifts,row('2027-01-15','Black')];
  expect(traffordDates(friday,visits(extra,...shifts.slice(1)),time)).toEqual([]);
  expect(traffordDates(friday,visits(...dates,row('2026-12-30','Blue')),time)).toEqual([]);
  expect(traffordDates(friday,visits(...dates,row('2027-01-18','Grey')),time)).toEqual([]);
  expect(traffordDates([weekday('2026-12-21')],visits(extra),time)[0].date).toBe('2026-12-28');
  const ref='12345679';
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({council:code,uprn:ref,dates})));
  const result=await withTraffordCalendar({...schedule,uprn:ref,postcode:'M41 7BH',collections:friday},'M417BH');
  expect(result.traffordBlueConflict).toBe(true);
  expect(result.collections.map(c=>[c.date,c.dateSource])).toEqual([
    ['2026-12-29','holiday'],['2027-01-03','holiday'],['2027-01-08','calendar'],['2027-01-15','calendar'],
  ]);
});

it('keeps the second Friday sequence when the extra blue date precedes the real paper collection',async()=>{
  const time=new Date('2026-12-19T10:00Z');
  vi.useFakeTimers();vi.setSystemTime(time);
  const friday=[weekday('2027-01-08')];
  const dates=[row('2026-12-28','Blue'),row('2026-12-30','Blue'),
    row('2027-01-03','Grey'),row('2027-01-08','Black'),row('2027-01-15','Grey')];
  for(const i of [1,2,3]){
    expect(traffordDates(friday,visits(...dates.filter((_,j)=>i!==j)),time)).toEqual([]);
  }
  for(const extra of [row('2026-12-29','Grey'),row('2027-01-03','Blue'),row('2027-01-08','Grey'),row('2027-01-11','Blue')]){
    expect(traffordDates(friday,visits(...dates,extra),time)).toEqual([]);
  }
  const ref='12345680';
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({council:code,uprn:ref,dates})));
  const result=await withTraffordCalendar({...schedule,uprn:ref,postcode:'M41 8RA',collections:friday},'M418RA');
  expect(result.traffordBlueConflict).toBe(true);
  expect(result.collections.map(c=>[c.date,c.colour,c.dateSource])).toEqual([
    ['2026-12-30','blue','holiday'],['2027-01-03','grey','holiday'],
    ['2027-01-08','black','calendar'],['2027-01-15','grey','calendar'],
  ]);
  expect(traffordFood(result.collections,'2026-12-19','bin').map(c=>c.date)).toEqual(['2026-12-28','2027-01-08','2027-01-15']);
  expect(traffordDates(friday,visits(...dates.slice(1)),new Date('2026-12-29'))).toEqual(result.collections);
});

it('does not apply the Christmas green bin replacement to a street caddy',()=>{
  const rows=['2026-12-25','2027-01-01','2027-01-08'].map(weekday);
  const caddy=traffordFood(rows,'2026-12-19','caddy');
  expect(caddy.map(c=>c.date)).toEqual(['2027-01-08']);
  expect(caddy[0]).toMatchObject({dateSource:'estimate',standardContainers:[{kind:'caddy',colour:'green'}]});
  expect(caddy[0].notes).toContain('estimated');
  expect(traffordFood(rows,'2026-12-19','bin')[0]).toMatchObject({
    date:'2026-12-28',dateSource:'holiday',standardContainers:[{kind:'bin',colour:'green'}]});
});

it('keeps only unambiguous Friday codes from the council calendar edition',async()=>{
  const {propertyToCollections,cachedTraffordDates}=await import('../adapters/trafford');
  const link='https://example.org/OTP%20Bin%20Calendar%202026-27%20FRI-A.pdf';
  const items=(links:string[],day='Friday')=>propertyToCollections({Id:uprn,Address:'Test',
    Collections:links.map(CalendarLink=>({CalendarLink,CollectionDay:day}))},now);
  expect(items([link]).every(c=>c.traffordRound==='FRI-A')).toBe(true);
  expect(items([link],'Monday')[0].traffordRound).toBeUndefined();
  for(const links of [[link,link],[link.replace('2026','2025')],[link+'?query'],['FRI-A.pdf']])
    expect(items(links)[0].traffordRound).toBeUndefined();
  const record={uprn,display:'Test',postcode:'M41 7BH',traffordWeekday:'friday',traffordRound:'FRI-A' as const};
  expect(cachedTraffordDates([record],{...record,traffordRound:'FRI-B'},now)?.[0].traffordRound).toBe('FRI-A');
});

it.each(['FRI-A','FRI-B'] as const)('checks %s before attaching the supplied Friday sequence',async round=>{
  vi.useFakeTimers();vi.setSystemTime(now);
  const a=round==='FRI-A';
  const dates=a?[row('2026-12-29','Grey'),row('2027-01-03','Blue'),row('2027-01-08','Grey')]:
    [row('2026-12-30','Blue'),row('2027-01-03','Grey'),row('2027-01-08','Black')];
  const ref=a?'12345781':'12345782';
  vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>Response.json({council:code,uprn:ref,dates})));
  const lookup=(traffordRound:'FRI-A'|'FRI-B')=>withTraffordCalendar({...schedule,uprn:ref,
    collections:[{...weekday('2027-01-08'),traffordRound}]},schedule.postcode);
  const ok=await lookup(round);
  expect(ok.provider).toBe('uk-bin-day');
  expect(ok.collections.map(c=>c.traffordRound)).toEqual([round,round,round]);
  const bad=await lookup(a?'FRI-B':'FRI-A');
  expect(bad.provider).toBeUndefined();
  expect(bad.traffordRoundConflict).toBe(true);
  expect(bad.collections.map(c=>c.bin_type)).toEqual(['other']);
});

it.each([
  ['Monday','MON-A'],['Monday','MON-B'],['Tuesday','TUE-A'],['Tuesday','TUE-B'],
  ['Wednesday','WED-A'],['Wednesday','WED-B'],['Thursday','THUR-A'],['Thursday','THUR-B'],
] as const)('retains a matching %s %s label only through the calendar edition',async(day,round)=>{
  const {propertyToCollections,cachedTraffordDates}=await import('../adapters/trafford');
  const record={uprn,display:'Test',postcode:'M33 2TG',traffordWeekday:day.toLowerCase(),traffordRound:round};
  const link='https://example.org/OTP Bin Calendar 2026-27 '+round+'.pdf';
  const props={Id:uprn,Address:record.display,Collections:[{CollectionDay:day,CalendarLink:link}]};
  const march=new Date('2027-03-21T12:00:00Z');
  const dates=propertyToCollections(props,march);
  expect(dates[0].traffordRound).toBe(round);
  expect(dates.at(-1)?.traffordRound).toBeUndefined();
  expect(cachedTraffordDates([record],{...record,traffordRound:'FRI-B'},march)?.map(r=>r.traffordRound))
    .toEqual(dates.map(r=>r.traffordRound));
  expect(cachedTraffordDates([{...record,traffordWeekday:'friday'}],record,march)?.[0].traffordRound).toBeUndefined();
  expect(cachedTraffordDates([record,record],record,march)).toBeNull();
  expect(propertyToCollections({...props,Collections:[{CollectionDay:'Friday',CalendarLink:link}]},march)[0].traffordRound).toBeUndefined();
});
