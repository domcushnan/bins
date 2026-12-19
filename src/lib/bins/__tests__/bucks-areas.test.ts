import {expect,it} from 'vitest';
import {bucksArea,bucksOptions} from '../adapters/bucks-festive';
import {standardContainers} from '../containers';
import {obsoleteSchedule} from '../collection-time';
import {collectionLabel} from '../collection-label';
import areas from '../bucks-areas.json';

it('only suggests one area per matched postcode, leaving borderline cases unassigned',()=>{
  const all=[...areas.north.split(' '),...areas.south.split(' ')];
  expect(new Set(all).size).toBe(all.length);
  expect(bucksArea('hp199ru')).toBe('north');
  expect(bucksArea('HP11 2SR')).toBe('south');
  expect(bucksArea('HP14 3YE')).toBe('unknown');
  expect(bucksArea('HP19')).toBe('unknown');
  expect(bucksArea('SY22 6FG')).toBe('unknown');
});
it('separates southern paper boxes and retains warning labels on area changes',()=>{
  const code='E06000060';
  const [c]=bucksOptions('HP11 2SR',new Date('2026-12-19T08:00Z'))[0].collections;
  expect(standardContainers(code,c).map(x=>x.kind)).toEqual(['bin','box']);
  expect(standardContainers(code,{...c,bucksArea:'north'})).toMatchObject([{colour:'green',lid:'blue'}]);
  expect(standardContainers(code,{...c,bucksArea:'unknown'})).toEqual([]);
  expect(collectionLabel(code,{...c,bucksArea:'unknown'})).toBe('Recycling (estimated)');
  expect(obsoleteSchedule(code,[c])).toBe(false);
  expect(obsoleteSchedule(code,[{...c,bucksArea:undefined}])).toBe(true);
});
