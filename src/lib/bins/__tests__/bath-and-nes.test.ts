import {expect,it} from 'vitest';
import {bathCollections} from '../adapters/bath-and-nes';
import {collectionLabel} from '../collection-label';
import {obsoleteSchedule} from '../collection-time';
import {withStandardContainers} from '../containers';

const now=new Date('2026-12-19T07:00Z');
const gss_code='E06000022';
const entry={featureType:'Recycling',nextCollectionDate:'2026-12-22T00:00:00',week:'Weekly'};
const bin=(what:string)=>({featureDisplayName:'Recycling Bin for '+what+'  (240L)'});

it('keeps all four bins on one council date and does not infer their colours',()=>{
  const rows=bathCollections([{...entry,features:['Food','Cans and Plastics','Glass','Paper','Paper'].map(bin)}],now);
  const {collections}=withStandardContainers({gss_code,collections:rows});
  expect(collections.map(c=>c.bin_type)).toEqual(['food','recycling','glass']);
  expect(collections.map(c=>collectionLabel(gss_code,c))).toEqual(['Food waste','Recycling · Cans and Plastics · Paper','Glass']);
  expect(collections.every(c=>c.colour==='unknown' && c.dateSource==='council')).toBe(true);
  expect(collections.flatMap(c=>c.standardContainers)).toHaveLength(4);
  expect(obsoleteSchedule(gss_code,rows)).toBe(false);
  expect(obsoleteSchedule(gss_code,[{...rows[0],dateSource:undefined}])).toBe(true);
});

it('keeps explicitly black rubbish bins, skips past dates and merges same-day recycling entries',()=>{
  const rows=bathCollections([
    {...entry,nextCollectionDate:'2026-12-18'},
    {...entry,nextCollectionDate:'2027-02-30'},
    {...entry,featureType:'Residual',week:'B',features:[{featureDisplayName:'Black Rubbish Bin (1100L)'}]},
    {...entry,features:[bin('Paper')]},{...entry,week:'B',features:[bin('Cardboard')]},
  ],now);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({colour:'black',frequency:'fortnightly',bin_type:'general'});
  expect(rows[1].frequency).toBe('unknown');
  expect(rows[1].standardContainers?.map(c=>c.contents)).toEqual(['Paper','Cardboard']);
});
