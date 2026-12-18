import {expect,it} from 'vitest';
import {preston,prestonChoices} from '../adapters/preston';
import {collectionLabel} from '../collection-label';
import {coverageResult} from '../coverage-window';
import {buildCalendar} from '../accounts/ics';

const pc='PR1 6LB',code='E07000123',now=new Date('2026-12-18T10:00Z');
const rows=prestonChoices(pc,now);
it('keeps both Preston recycling lids and a weekly caddy on every standard round',()=>{
  expect(new Set(rows.map(r=>r.choice.uprn)).size).toBe(10);
  for(const row of rows){
    expect(row.collections.every(c=>c.dateSource==='estimate' && collectionLabel(code,c).includes('estimated'))).toBe(true);
    expect(row.collections.filter(c=>c.bin_type==='food')).toHaveLength(6);
    expect(row.collections.some(c=>['2026-12-25','2026-12-28','2027-01-01'].includes(c.date))).toBe(false);
  }
  expect(rows[0].collections.slice(0,3).map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-21','black'],['2026-12-21','silver'],['2027-01-04','black']]);
  expect(rows[1].collections.slice(0,3).map(c=>c.colour)).toEqual(['red','yellow','silver']);
});
it('keeps calendar phase across skipped weeks and excludes uncertain dates from export',()=>{
  const row=rows.find(r=>r.choice.display==='Friday · Black bin on 11 December')!;
  const dates=row.collections.filter(c=>c.bin_type==='general').map(c=>c.date);
  expect(dates[0]).toBe('2027-01-08');
  const next=prestonChoices(pc,new Date('2027-01-07')).find(r=>r.choice.uprn===row.choice.uprn)!;
  expect(next.choice.display).toBe('Friday · Red and yellow lids on 18 December');
  expect(next.collections[0].date).toBe(dates[0]);
  const ics=buildCalendar({code,council:'Preston',collections:row.collections,siteUrl:'https://example.org',uidSeed:'test',now});
  expect(ics).toMatch(/estimated/i);
  expect(ics).not.toMatch(/DTSTART[^\n]*(20261225|20270101)/);
});
it('rejects invented selections and retires estimates before Easter',async()=>{
  expect(await preston.lookupSelection!(pc,'pr26-invalid')).toBeNull();
  expect(prestonChoices(pc,new Date('2027-03-26'))).toEqual([]);
  expect(coverageResult(code,'estimates','2027-03-26')).toBe('unresolved');
});
