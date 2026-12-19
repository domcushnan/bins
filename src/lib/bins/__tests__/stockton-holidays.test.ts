import {expect,it} from 'vitest';
import {stocktonTimetable,stocktonNextWeek,stocktonServices} from '../stockton-holidays';
import {mapEvents} from '../uk-bin-day';
import {readCopy} from '../device-calendar';
import {buildCalendar} from '../accounts/ics';
import {standardContainers,swatch} from '../containers';
import {uplandsBags} from '../uplands-bags';

const code='E06000004', uprn='12345678';
const now=new Date('2026-12-19T10:00Z');
function parse(days:string[],at=now){
  const dates=days.flatMap(date=>['Waste','Recycling'].map(label=>({date,type:{label}})));
  return mapEvents({council:code,uprn,dates},uprn,at,code);
}
it.each([['2026-12-25','2026-12-28'],['2027-01-01','2027-01-04']])('keeps the %s round through the weekend without double shifting', (friday,monday)=>{
  const visits=parse([friday],new Date(monday+'T05:00Z'));
  expect(visits.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    [monday,'general','holiday'],[monday,'recycling','holiday'],[monday,'food','calendar'],
  ]);
  expect(parse([friday,monday]).map(c=>c.date)).toEqual([monday,monday,monday]);
  expect(parse([monday,friday]).map(c=>c.date)).toEqual([monday,monday,monday]);
  expect(parse([friday],new Date('2027-01-05'))).toEqual([]);
  const old=visits.map(c=>({...c,date:friday}));
  const saved={collections:old,address:'12 Sample Street, TS18 4QH',postcode:'TS18 4QH',uprn:'pm-'+uprn,
    council:'Stockton',gss_code:code,cached_at:now.toISOString(),expires_at:new Date(+now+3600000).toISOString()};
  expect(readCopy(JSON.stringify(saved),now)).toBeNull();
  expect(readCopy(JSON.stringify({...saved,collections:visits}),now)).not.toBeNull();
  const feed=buildCalendar({code,council:'Stockton',uidSeed:'test',siteUrl:'https://example.org',collections:[...old,...visits],now});
  expect(feed).not.toContain(friday.replaceAll('-',''));
  expect(feed).toContain(monday.replaceAll('-',''));
  expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(1);
});
it('preserves normal Stockton Thursdays and keeps caddy reminders distinct',()=>{
  const events=parse(['2026-12-24','2026-12-31']);
  expect(events.map(c=>c.colour)).toEqual(['green','unknown','grey','green','unknown','grey']);
  expect(events.filter(c=>c.dateSource==='holiday')).toHaveLength(0);
  expect(events.filter(c=>c.bin_type==='food').every(c=>c.dateSource==='calendar')).toBe(true);
});
it('recognises the pink plastics sack only on the appropriate Swansea service',()=>{
  const [pink]=uplandsBags([{date:'2026-12-23',bin_type:'food',colour:'unknown',frequency:'weekly'}],'pink');
  expect(standardContainers('W06000011',pink)[0]).toMatchObject({kind:'sack',colour:'pink'});
  expect(swatch('pink')).toBeDefined();
  expect(standardContainers('W06000011',{...pink,notes:undefined})).toEqual([]);
});

it('shows only the published Stockton weeks, with refuse dependent on a matching choice',()=>{
  for(const [day,d1,d2] of [['Tuesday','22','29'],['Wednesday','23','30'],['Thursday','24','31']]){
    const days=stocktonTimetable(day,'2026-12-'+d2,'2026-12-19');
    expect(days.map(d=>d.date)).toEqual(['2026-12-'+d1,'2026-12-'+d2]);
    expect(days.map(d=>d.general)).toEqual([false,true]);
  }
  expect(stocktonTimetable('Monday','','2026-12-19')).toEqual([]);
  expect(stocktonTimetable('Friday','2026-12-24','2026-12-28').map(d=>[d.date,d.general]))
    .toEqual([['2026-12-28',false],['2027-01-04',false]]);
  expect(stocktonTimetable('Friday','2027-01-01','2026-12-29')).toEqual([
    {date:'2027-01-04',usual:'2027-01-01',general:true},
  ]);
  expect(stocktonTimetable('Friday','','2027-01-05')).toEqual([]);
});

it('offers one conditional weekly reminder only after a single matched Stockton recycling day',()=>{
  for(const [reported,usual,date] of [
    ['2026-12-22','2026-12-29','2026-12-29'],
    ['2026-12-23','2026-12-30','2026-12-30'],
    ['2026-12-24','2026-12-31','2026-12-31'],
    ['2026-12-25','2027-01-01','2027-01-04'],
    ['2026-12-28','2027-01-01','2027-01-04'],
  ]){
    const events=parse([reported]);
    expect(stocktonNextWeek(events,'2026-12-19')).toEqual({date,usual});
    expect(events).toHaveLength(3);
    expect(stocktonNextWeek(parse([reported,usual]),'2026-12-19')).toBeNull();
    expect(stocktonNextWeek(events.filter(c=>c.bin_type!=='recycling'),'2026-12-19')).toBeNull();
    expect(stocktonNextWeek(events.map(c=>({...c,dateSource:'estimate'})),'2026-12-19')).toBeNull();
    expect(stocktonNextWeek(events,'2026-12-29')).toBeNull();
  }
});

it('preserves a separately reported green bin on the next weekly Stockton date',()=>{
  const events=mapEvents({council:code,uprn,dates:[
    {date:'2026-12-22',type:{label:'Recycling'}},{date:'2026-12-29',type:{label:'Waste'}},
  ]},uprn,now,code);
  expect(stocktonNextWeek(events,'2026-12-19')).toEqual({date:'2026-12-29',usual:'2026-12-29'});
  expect(events.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-22','recycling'],['2026-12-22','food'],['2026-12-29','general'],['2026-12-29','food'],
  ]);
  for(const change of [{date:'2026-12-30'},{bin_type:'food' as const},{dateSource:'estimate' as const}])
    expect(stocktonNextWeek([...events.slice(0,2),{...events[2],...change}],'2026-12-19')).toBeNull();
});

it('keeps Stockton farm red and blue weeks separate across Friday moves',()=>{
  for(const green of ['2026-12-25','2027-01-01']){
    const rows=stocktonServices('Friday',green,'2026-12-19','farm');
    expect(rows.map(r=>r.date)).toEqual(['2026-12-28','2027-01-04']);
    expect(rows.every(r=>r.general===(r.usual===green) && r.recycling!==r.general)).toBe(true);
    expect(stocktonServices('Friday',green,'2026-12-29','farm')).toEqual(rows.slice(1));
  }
  for(const unknown of ['','2026-12-28','2026-12-22'])
    expect(stocktonServices('Friday',unknown,'2026-12-19','farm').every(r=>!r.general&&!r.recycling)).toBe(true);
});
it('keeps both back alley services weekly without assuming a standard green bin',()=>{
  expect(stocktonServices('Tuesday','','2026-12-19','alley').map(r=>[r.general,r.recycling])).toEqual([[true,true],[true,true]]);
  expect(stocktonServices('Tuesday','2026-12-22','2026-12-19','standard').map(r=>[r.general,r.recycling])).toEqual([[true,true],[false,true]]);
});

it.each([
  ['2026-12-22','2026-12-22'],['2026-12-23','2026-12-23'],['2026-12-24','2026-12-24'],
  ['2026-12-25','2026-12-28'],['2026-12-29','2026-12-29'],['2026-12-30','2026-12-30'],
  ['2026-12-31','2026-12-31'],['2027-01-01','2027-01-04'],
])('keeps the caddy on a listed Stockton waste day %s after any earlier recycling has passed',(reported,date)=>{
  const dates=[reported,date].map(day=>({date:day,type:{label:'Waste'}}));
  const events=mapEvents({council:code,uprn,dates},uprn,new Date(date+'T04:00Z'),code);
  const food=events.filter(e=>e.bin_type==='food');
  expect(food).toMatchObject([{date,colour:'grey',notes:'Food caddy (reminder)',dateSource:'calendar'}]);
  expect(standardContainers(code,food[0])).toEqual([{kind:'caddy',colour:'grey',contents:'Food waste'}]);
  expect(stocktonNextWeek(events,date)).toBeNull();
  dates.push({date,type:{label:'Food waste'}});
  expect(mapEvents({council:code,uprn,dates},uprn,now,code).filter(e=>e.bin_type==='food'))
    .toMatchObject([{date,dateSource:'council'}]);
});

it('never adds a festive Stockton waste-day caddy on an unsupported day or an inconsistent round',()=>{
  for(const date of ['2026-12-21','2026-12-26','2027-01-05','2026-12-30']){
    const dates=[{date,type:{label:'Waste'}},{date:'2026-12-22',type:{label:'Recycling'}}];
    expect(mapEvents({council:code,uprn,dates},uprn,now,code).filter(e=>e.bin_type==='food').map(e=>e.date))
      .toEqual(['2026-12-22']);
  }
});
