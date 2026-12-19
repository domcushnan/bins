import {standardContainers} from '../containers';
import calendar from '../adapters/causeway-calendar.json';
import {buildCalendar} from '../accounts/ics';
import {obsoleteSchedule} from '../collection-time';
import {expect,it} from 'vitest';
import {causewayDates, causewayCoastGlensAdapter} from '../adapters/causeway-coast-glens';
import {estimateRisk} from '../date-source';

it('requires area and weekday, including for split postcode districts', async () => {
  const choices = await causewayCoastGlensAdapter.lookupAddresses('BT53 6BE');
  expect(new Set(choices.map(c => c.uprn)).size).toBe(20);
  expect(causewayDates('Moyle')).toEqual([]);
  expect(estimateRisk('N09000004')).toBeNull();
});

it.each(['Coleraine','Ballymoney','Moyle','Limavady'])('moves both Fridays for %s without swapping colours', area => {
  const id = 'week1/'+area+'/Friday';
  const [first,second] = ['Moyle','Limavady'].includes(area) ? ['blue','black'] : ['black','blue'];
  const rows = causewayDates(id,new Date('2026-12-18'));
  expect(rows.slice(0,4).map(c=>[c.date,c.colour,c.dateSource])).toEqual([
    ['2026-12-18',first,'calendar'],['2026-12-27',second,'holiday'],
    ['2027-01-02',first,'holiday'],['2027-01-08',second,'calendar'],
  ]);
  expect(causewayDates(id,new Date('2026-12-26'))[0]).toEqual(rows[1]);
  expect(causewayDates(id,new Date('2027-01-02'))[0]).toEqual(rows[2]);
  expect(causewayDates(id,new Date('2027-01-03'))[0]).toEqual(rows[3]);
  expect(causewayDates('week1/'+area+'/Thursday',new Date('2026-12-24')).slice(0,2).map(c=>c.date))
    .toEqual(['2026-12-24','2026-12-31']);
});

it('refreshes old rows and exports only updated dates with colour and manual selection warning',()=>{
  const code='N09000004';
  const rows=causewayDates('week1/Limavady/Friday',new Date('2026-12-24'));
  const old={...rows[1],date:'2027-01-01',dateSource:undefined};
  expect(obsoleteSchedule(code,[old])).toBe(true);
  expect(obsoleteSchedule(code,rows)).toBe(false);
  const ics=buildCalendar({code,council:'Causeway',collections:[old,...rows],uidSeed:'test',siteUrl:'https://example.org'});
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20270101');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261227');
  expect(ics).toContain('DTSTART;VALUE=DATE:20270102');
  expect(ics).toContain('Bins: Black bin');
  expect(ics).not.toContain('Estimated —');
  expect(obsoleteSchedule(code,[{...old,date:'2027-01-08',dateSource:'estimate'}])).toBe(true);
  expect(ics).toContain('Bins: Blue bin');
});

it('applies the former district’s July changes and stops at the end of the calendar', () => {
  const now = new Date('2027-07-09');
  expect(causewayDates('week1/Limavady/Monday',now)[0].date).toBe('2027-07-09');
  expect(causewayDates('week1/Moyle/Monday',now)[0].date).toBe('2027-07-10');
  expect(causewayDates('week1/Ballymoney/Tuesday',now)[0].date).toBe('2027-07-11');
  expect(causewayDates('week1/Coleraine/Friday',new Date('2028-01-01'))).toEqual([]);
});

it('covers 55 printed working weeks with no duplicate days and consistent equipment',()=>{
  const printed=Object.entries(calendar).flatMap(([month,bands])=>
    [...bands.blue,...bands.black].map(n=>month+'-'+String(n).padStart(2,'0')));
  expect(printed).toHaveLength(275);
  expect(new Set(printed).size).toBe(275);
  expect(printed.every(d=>new Date(d).getUTCDay()%6!==0 && d>='2026-12-14' && d<='2027-12-31')).toBe(true);
  for(const area of ['Coleraine','Ballymoney','Limavady','Moyle']){
    for(const day of ['Monday','Tuesday','Wednesday','Thursday','Friday']){
      const rows=causewayDates('week1/'+area+'/'+day,new Date('2027-12-27'));
      expect(rows).toHaveLength(1);
      const blue=area==='Limavady'||area==='Moyle';
      expect(standardContainers('N09000004',rows[0])).toEqual([
        {kind:'bin',colour:blue?'blue':'black',contents:blue?'Recycling':'General waste'}
      ]);
      expect(standardContainers('N09000004',{...rows[0],bin_type:'garden'})).toEqual([]);
    }
  }
});

it('returns and exports every remaining printed date across all 20 district and weekday choices',async()=>{
  const now=new Date('2026-12-19T10:00Z');
  const choices=await causewayCoastGlensAdapter.lookupAddresses('BT53 6BE');
  let moved=0;
  for(const choice of choices){
    const rows=causewayDates(choice.uprn,now);
    expect(rows).toHaveLength(54);
    expect(new Set(rows.map(c=>c.date)).size).toBe(54);
    expect(rows.at(-1)?.date.startsWith('2027-12-')).toBe(true);
    const ics=buildCalendar({code:'N09000004',council:'Causeway',collections:rows,uidSeed:'test',siteUrl:'https://example.org',now});
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(54);
    for(const r of rows){
      if(r.dateSource!=='holiday')continue;
      moved++;
      expect(r.usualDate).toBeDefined();
      expect(ics).not.toContain('DTSTART;VALUE=DATE:'+r.usualDate?.replaceAll('-',''));
      expect(ics).toContain('DTSTART;VALUE=DATE:'+r.date.replaceAll('-',''));
    }
  }
  expect(moved).toBe(14);
});
