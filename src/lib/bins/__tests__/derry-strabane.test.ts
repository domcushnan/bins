import { it, expect } from 'vitest';
import { derryOptions, derryStrabaneAdapter, GSS_CODE } from '../adapters/derry-strabane';
import { jointService } from '../shared-service';
import { collectionLabel } from '../collection-label';
import { estimateRisk } from '../date-source';

const pc='BT48 7NN';
const options=derryOptions(pc,new Date('2026-12-18T06:00Z'));
it('applies both Friday changes and returns to nominal weeks',()=>{
  expect(new Set(options.map(o=>o.choice.uprn)).size).toBe(60);
  const rows=options[4].collections;
  expect(rows.slice(0,5).map(c=>[c.date,c.colour,c.dateSource])).toEqual([
    ['2026-12-18','black','calendar'],['2026-12-19','blue','holiday'],
    ['2027-01-02','black','holiday'],['2027-01-08','blue','estimate'],['2027-01-15','black','estimate'],
  ]);
  expect(collectionLabel(GSS_CODE,rows[1])).toContain('Holiday timetable');
  expect(collectionLabel(GSS_CODE,rows[3])).toContain('(estimated)');
  expect(estimateRisk(GSS_CODE)).toBe('mixed');
});
it('keeps ordinary dates, excludes unknown services and expires projections',()=>{
  expect(options.slice(0,4).map(o=>o.collections[0].date)).toEqual(['2026-12-21','2026-12-22','2026-12-23','2026-12-24']);
  expect(options.slice(0,5).every(o=>o.collections.every(c=>['general','recycling'].includes(c.bin_type)))).toBe(true);
  expect(derryOptions(pc,new Date('2027-02-13'))).toEqual([]);
});
it('rejects foreign choices and administrative disables',async()=>{
  expect(await derryStrabaneAdapter.lookupSelection!('BT48 1AA',options[0].choice.uprn)).toBeNull();
  const row={gss_code:GSS_CODE,active:false,adapter_type:'custom',scrape_status:'planned',last_success:null,notes:'No per-address API — Bin-Ovation app only'};
  expect(jointService(GSS_CODE,row)).toBe(true);
  expect(jointService(GSS_CODE,{...row,scrape_status:'error'})).toBe(false);
  expect(jointService(GSS_CODE,{...row,notes:'disabled'})).toBe(false);
});

it.each([
  ['/blue','garden',['2026-12-19']],
  ['/black','garden',['2027-01-02']],
  ['/caddy','food',['2026-12-19','2027-01-02']],
] as const)('uses only the selected same-day service %s',(suffix,type,holidays)=>{
  const selected=options.find(o=>o.choice.uprn===options[4].choice.uprn+suffix)!;
  const brown=selected.collections.filter(c=>c.colour==='brown');
  expect(brown.every(c=>c.bin_type===type)).toBe(true);
  expect(brown.filter(c=>c.dateSource==='holiday').map(c=>c.date)).toEqual(holidays);
  expect(brown.filter(c=>c.dateSource!=='holiday').every(c=>c.dateSource==='estimate')).toBe(true);
  expect(selected.collections.filter(c=>c.colour!=='brown')).toEqual(options[4].collections);
  expect(derryOptions(pc,new Date('2026-12-20')).find(o=>o.choice.uprn===selected.choice.uprn)!
    .collections.every(c=>c.date>'2026-12-19')).toBe(true);
});

it.each([
  ['Monday/blue/Friday','2026-12-19','holiday','2027-01-08'],
  ['Monday/black/Friday','2027-01-02','holiday','2027-01-15'],
  ['Friday/blue/Monday','2026-12-21','estimate','2027-01-04'],
  ['Friday/black/Tuesday','2026-12-29','estimate','2027-01-12'],
])('moves only the correct weekday for %s',(id,first,source,next)=>{
  const rows=derryOptions(pc,new Date('2026-12-19T12:00Z'));
  const chosen=rows.find(o=>o.choice.uprn.endsWith('-'+id))!;
  const brown=chosen.collections.filter(e=>e.colour==='brown');
  expect(brown.slice(0,2).map(e=>[e.date,e.dateSource])).toEqual([[first,source],[next,'estimate']]);
  expect(chosen.collections.filter(e=>e.colour!=='brown')).toEqual(
    rows.find(o=>o.choice.display===id.split('/')[0])!.collections);
  const dates=chosen.collections.map(e=>e.date);
  expect(dates).toEqual([...dates].sort());
  expect(new Set(dates).size).toBe(dates.length);
  expect(rows.some(o=>o.choice.uprn.includes('/caddy/'))).toBe(false);
});

it('shows the right original dates for separate brown and main holiday collections',()=>{
  const rows=derryOptions(pc,new Date('2026-12-19T12:00Z'));
  const pick=rows.find(r=>r.choice.uprn.endsWith('-Friday/black'))!;
  expect(pick.choice.weekdayPreview.map(c=>c.usualDate)).toEqual(['2026-12-25','2027-01-01']);
  expect(collectionLabel(GSS_CODE,pick.choice.weekdayPreview[1])).toContain('moved from 1 Jan');
  for(const r of rows)for(const preview of r.choice.weekdayPreview){
    expect(r.collections.find(c=>c.colour===preview.colour)).toEqual(preview);
  }
});
it('keeps the last separate brown visit even after the main weekday runs out',()=>{
  const rows=derryOptions(pc,new Date('2027-02-12T10:00Z'));
  expect(rows.some(r=>r.choice.display==='Monday')).toBe(false);
  const last=rows.find(r=>r.choice.uprn.endsWith('-Monday/black/Friday'))!;
  expect(last.collections).toMatchObject([{date:'2027-02-12',colour:'brown',dateSource:'estimate'}]);
  expect(last.choice.weekdayPreview).toEqual(last.collections);
});
