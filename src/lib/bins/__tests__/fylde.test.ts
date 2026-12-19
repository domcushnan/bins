import {fyldePublishedDates,fyldeWeekdays} from '../fylde-holidays';
import {afterEach,expect,it,vi} from 'vitest';
import {fyldeChoices,fylde} from '../adapters/fylde';
import {residentAdapter} from '../adapters/alternating-rounds';
import {estimateRisk} from '../date-source';
import {collectionLabel} from '../collection-label';

const code='E07000119';
const pc='FY8 2HA';
const now=new Date('2026-12-18T12:00Z');
const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',last_scraped:null,last_success:null,
  notes:'Waste portal needs an account and registered property; no anonymous lookup.'};
afterEach(()=>vi.useRealTimers());

it('applies all ten holiday dates without projecting garden or food subscriptions',()=>{
  const rows=fyldeChoices(pc,now);
  expect(new Set(rows.map(x=>x.choice.uprn)).size).toBe(40);
  const expected=[['12-19','12-28'],['12-21','12-29'],['12-22','12-30'],['12-23','12-31'],['12-24','01-02']];
  for(const {choice,collections} of rows){
    const dates=[...new Set(collections.map(c=>c.date))];
    expect(dates).toHaveLength(6);
    expect(dates.filter(d=>d>='2026-12-19' && d<='2027-01-02').map(d=>d.slice(5))).toEqual(expected[Number(choice.uprn.split('-')[1])]);
    expect(collections.every(c=>c.bin_type!=='garden' && c.dateSource==='estimate' && collectionLabel(code,c).includes('(estimated)'))).toBe(true);
    expect(collections.filter(c=>c.bin_type==='food')).toHaveLength(choice.uprn.endsWith('-food')?6:0);
  }
  expect(estimateRisk(code)).toBe('estimated');
});
it('keeps a stable rotation through early collections and distinguishes weekly green sacks',()=>{
  const bin=fyldeChoices(pc,now).find(r=>r.choice.display==='Monday · Grey bin on 14 December' && r.choice.uprn.endsWith('-standard'))!;
  expect(bin.collections.slice(0,3).map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-19','blue'],['2026-12-19','brown'],['2026-12-28','grey']]);
  const later=fyldeChoices(pc,new Date('2026-12-20T00:00Z')).find(r=>r.choice.uprn===bin.choice.uprn)!;
  expect(later.choice.display).toBe('Monday · Blue and brown bins on 19 December');
  expect(later.collections[0].date).toBe('2026-12-28');
  const sacks=fyldeChoices(pc,now).find(r=>r.choice.display==='Friday · Sacks only on 11 December' && r.choice.uprn.endsWith('-food'))!;
  expect(sacks.collections.filter(c=>c.bin_type==='general')).toHaveLength(6);
  expect(sacks.collections.filter(c=>c.bin_type==='recycling')).toHaveLength(3);
  expect(sacks.collections.filter(c=>c.date==='2026-12-18').map(c=>c.bin_type)).toEqual(['general','recycling','food']);
});
it('limits the offline option to the original account-only plan and expires before Easter',async()=>{
  vi.useFakeTimers().setSystemTime(now);
  expect(residentAdapter(code,plan,pc)).toBe(fylde);
  expect(residentAdapter(code,{...plan,notes:'Disabled'},pc)).toBeNull();
  expect(residentAdapter(code,{...plan,active:true},pc)).toBeNull();
  expect(await fylde.getCollections({postcode:pc,uprn:'fy26-invalid',display:'Unknown'})).toEqual([]);
  vi.setSystemTime(new Date('2027-03-26T00:00Z'));
  expect(residentAdapter(code,plan,pc)).toBeNull();
  expect(fyldeChoices(pc)).toEqual([]);
});

it('shows only the ten printed dates without asking for a bin rotation',()=>{
  const printed=fyldeWeekdays.map(day=>fyldePublishedDates(day,'2026-12-19'));
  expect(printed.map(rows=>rows.map(r=>r.date))).toEqual([
    ['2026-12-19','2026-12-28'],['2026-12-21','2026-12-29'],['2026-12-22','2026-12-30'],
    ['2026-12-23','2026-12-31'],['2026-12-24','2027-01-02']]);
  expect(printed.flat().filter(r=>r.date===r.normal)).toHaveLength(4);
  expect(fyldePublishedDates('','2026-12-19')).toEqual([]);
});

it('expires by the moved date, preserving the late New Year collection',()=>{
  expect(fyldePublishedDates('Monday','2026-12-20')).toEqual([{normal:'2026-12-28',date:'2026-12-28'}]);
  expect(fyldePublishedDates('Friday','2027-01-02')).toEqual([{normal:'2027-01-01',date:'2027-01-02'}]);
  for(const day of fyldeWeekdays)expect(fyldePublishedDates(day,'2027-01-03')).toEqual([]);
});
