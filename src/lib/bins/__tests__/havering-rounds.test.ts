import {expect,it} from 'vitest';
import {scheduleDates} from '../collection-time';
import {haveringRounds} from '../havering-rounds';
import type {BinCollection} from '../types';

const row=(date:string,bin_type:BinCollection['bin_type']='general'):BinCollection=>
  ({date,bin_type,frequency:'fortnightly',colour:'unknown'});

it('repairs cached Christmas intervals without altering a single Havering date',()=>{
  const visits=['2026-12-22','2026-12-31','2027-01-07','2027-01-13'].flatMap(day=>[row(day),row(day,'recycling')]);
  const actual=scheduleDates('E09000016',visits).collections;
  expect(actual).toEqual(visits.map(v=>({...v,frequency:'weekly'})));
  expect(haveringRounds(actual)).toEqual(actual);
  expect(visits.every(v=>v.frequency==='fortnightly')).toBe(true);
  expect(scheduleDates('E09000017',visits).collections).toEqual(visits);
});
it('handles Friday changes across New Year and the return to normal collections',()=>{
  const visits=['2026-12-18','2026-12-29','2027-01-05','2027-01-11','2027-01-16','2027-01-22'].map(d=>row(d));
  expect(haveringRounds(visits).every(v=>v.frequency==='weekly')).toBe(true);
});
it('keeps separate services and leaves uncertain intervals unclassified',()=>{
  const visits=[row('2026-12-22'),row('2027-01-07'),row('2027-01-08','garden'),row('2026-12-22','recycling')];
  expect(haveringRounds(visits).map(v=>v.frequency)).toEqual(['fortnightly','fortnightly','fortnightly','unknown']);
  expect(haveringRounds([...visits,row('2027-01-13')])[0].frequency).toBe('unknown');
});

it('uses orange for legacy recycling entries without touching another authority or bin',()=>{
  const old=[{...row('2026-12-22','recycling'),colour:'blue'},{...row('2026-12-22'),colour:'black'}];
  expect(scheduleDates('E09000016',old).collections.map(c=>c.colour)).toEqual(['orange','black']);
  expect(scheduleDates('E09000017',old).collections[0].colour).toBe('blue');
  expect(old[0].colour).toBe('blue');
});
