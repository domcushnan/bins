import { it, expect } from 'vitest';
import { derryOptions, derryStrabaneAdapter, GSS_CODE } from '../adapters/derry-strabane';
import { jointService } from '../shared-service';
import { collectionLabel } from '../collection-label';
import { estimateRisk } from '../date-source';

const pc='BT48 7NN';
const options=derryOptions(pc,new Date('2026-12-18T06:00Z'));
it('applies both Friday changes and returns to nominal weeks',()=>{
  expect(options).toHaveLength(5);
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
  expect(options.every(o=>o.collections.every(c=>['general','recycling'].includes(c.bin_type)))).toBe(true);
  expect(derryOptions(pc,new Date('2027-02-13'))).toEqual([]);
});
it('rejects foreign choices and administrative disables',async()=>{
  expect(await derryStrabaneAdapter.lookupSelection!('BT48 1AA',options[0].choice.uprn)).toBeNull();
  const row={gss_code:GSS_CODE,active:false,adapter_type:'custom',scrape_status:'planned',last_success:null,notes:'No per-address API — Bin-Ovation app only'};
  expect(jointService(GSS_CODE,row)).toBe(true);
  expect(jointService(GSS_CODE,{...row,scrape_status:'error'})).toBe(false);
  expect(jointService(GSS_CODE,{...row,notes:'disabled'})).toBe(false);
});
