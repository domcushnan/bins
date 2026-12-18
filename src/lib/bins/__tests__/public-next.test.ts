import { westLothianDates } from '../adapters/west-lothian';
import { it,expect } from 'vitest';
import { croydonDates } from '../adapters/croydon';
import { knowsleyDates } from '../adapters/knowsley';
import { labelChoices } from '../adapters/_label-choices';
import { collectionLabel } from '../collection-label';

const now = new Date('2026-12-18T12:00Z');

it('keeps both Croydon recycling streams and only explicit upcoming visits',()=>{
  const dates = croydonDates('Garden waste\nDue today\nFriday 18 December 2026\nFood waste\nMost recent collection\nFriday 18 December 2026\nPaper and card recycling\nNext collection\nThursday 31 December 2026\nGlass, plastics, cans and cartons recycling\nNext collection\nThursday 31 December 2026',now);
  expect(dates.map(c=>collectionLabel('E09000008',c))).toEqual(['Garden waste','Paper and card','Glass, plastics, cans and cartons']);
});

it('reads Knowsley colours and seasonal restart without inventing dates',()=>{
  const dates = knowsleyDates('Blue bin next collection date\nWednesday 10/03/2027\nNext food caddy collection date\nWednesday 23/12/2026\nGrey bin next collection date\nWednesday 16/12/2026',now);
  expect(dates.map(c=>c.bin_type)).toEqual(['food','garden']);
});

it('rejects duplicate labels, postcode mismatches and expired choices',()=>{
  const a = 'Example A AB1 2CD', b = 'Example B AB1 2CD';
  const {offers} = labelChoices('test','AB1 2CD',[a,b,b,'Other AB1 2CE']);
  expect(offers).toHaveLength(1);
  expect(labelChoices('test','AB1 2CD',[b,a]).match(offers[0].uprn)?.index).toBe(1);
  expect(labelChoices('test','AB1 2CD',[b]).match(offers[0].uprn)).toBeUndefined();
});

it('uses the explicit West Lothian date even if the usual day differs',()=>{
  const dates = westLothianDates([
    'Your Grey Bin collection day is: Friday Your next collection is on: Tuesday, December 22nd 2026',
    'Your Brown Bin collection day is: Friday Your next collection is on: Friday, December 11th 2026',
    'Your Blue Bin collection day is: Friday',
  ],now);
  expect(dates.map(c=>[c.date,c.bin_type])).toEqual([['2026-12-22','general']]);
});

it('keeps council descriptions for two recycling services on the same date',()=>{
  for(const code of ['E06000063','E07000211']){
    const row = {bin_type:'recycling',date:'2026-12-31',colour:'unknown',frequency:'unknown'} as const;
    expect(collectionLabel(code,row)).toBe('Recycling');
    expect(collectionLabel(code,{...row,notes:'Paper and cardboard'})).toBe('Paper and cardboard');
    expect(collectionLabel(code,{...row,notes:'Plastic and cans'})).toBe('Plastic and cans');
  }
});
