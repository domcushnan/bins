import {buildCalendar} from '../accounts/ics';
import {obsoleteSchedule} from '../collection-time';
import {expect,it} from 'vitest';
import {causewayDates, causewayCoastGlensAdapter} from '../adapters/causeway-coast-glens';
import {estimateRisk} from '../date-source';

it('requires area and weekday, including for split postcode districts', async () => {
  const choices = await causewayCoastGlensAdapter.lookupAddresses('BT53 6BE');
  expect(new Set(choices.map(c => c.uprn)).size).toBe(20);
  expect(causewayDates('Moyle')).toEqual([]);
  expect(estimateRisk('N09000004')).toBe('estimated');
});

it.each(['Coleraine','Ballymoney','Moyle','Limavady'])('moves both Fridays for %s without swapping colours', area => {
  const id = 'week1/'+area+'/Friday';
  const [first,second] = ['Moyle','Limavady'].includes(area) ? ['blue','black'] : ['black','blue'];
  const rows = causewayDates(id,new Date('2026-12-18'));
  expect(rows.slice(0,4).map(c=>[c.date,c.colour,c.dateSource])).toEqual([
    ['2026-12-18',first,'estimate'],['2026-12-27',second,'holiday'],
    ['2027-01-02',first,'holiday'],['2027-01-08',second,'estimate'],
  ]);
  expect(causewayDates(id,new Date('2026-12-26'))[0]).toEqual(rows[1]);
  expect(causewayDates(id,new Date('2027-01-02'))[0]).toEqual(rows[2]);
  expect(causewayDates(id,new Date('2027-01-03'))[0]).toEqual(rows[3]);
  expect(causewayDates('week1/'+area+'/Thursday',new Date('2026-12-24')).slice(0,2).map(c=>c.date))
    .toEqual(['2026-12-24','2026-12-31']);
});

it('refreshes old rows and exports only updated dates with colour and estimate warnings',()=>{
  const code='N09000004';
  const rows=causewayDates('week1/Limavady/Friday',new Date('2026-12-24'));
  const old={...rows[1],date:'2027-01-01',dateSource:undefined};
  expect(obsoleteSchedule(code,[old])).toBe(true);
  expect(obsoleteSchedule(code,rows)).toBe(false);
  const ics=buildCalendar({code,council:'Causeway',collections:[old,...rows],uidSeed:'test',siteUrl:'https://example.org'});
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20270101');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261227');
  expect(ics).toContain('DTSTART;VALUE=DATE:20270102');
  expect(ics).toContain('Estimated — Bins: Black bin');
  expect(ics).toContain('Estimated — Bins: Blue bin');
});

it('applies the former district’s July changes and stops at the end of the calendar', () => {
  const now = new Date('2027-07-09');
  expect(causewayDates('week1/Limavady/Monday',now)[0].date).toBe('2027-07-09');
  expect(causewayDates('week1/Moyle/Monday',now)[0].date).toBe('2027-07-10');
  expect(causewayDates('week1/Ballymoney/Tuesday',now)[0].date).toBe('2027-07-11');
  expect(causewayDates('week1/Coleraine/Friday',new Date('2028-01-01'))).toEqual([]);
});
