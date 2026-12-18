import {expect, it} from 'vitest';
import {islandDates, naHEileananSiarAdapter} from '../adapters/na-h-eileanan-siar';
import {collectionLabel} from '../collection-label';

it('keeps distinct collections from a Western Isles property across New Year', () => {
  const rows = islandDates(`
    Collection Date   Bin Type
    Tuesday 22/12/2026 NonRecycle
    Monday 04/01/2027 Organic
    Monday 04/01/2027 Recyclable
    Friday 22/01/2027 Glass
    Friday 22/01/2027 Glass
    Friday 32/01/2027 Glass
    Friday 11/12/2026 Glass
  `, new Date('2026-12-18'));
  expect(rows.map(c => [c.date,collectionLabel('S12000013',c)])).toEqual([
    ['2026-12-22','General waste'],['2027-01-04','Organic waste'],
    ['2027-01-04','Recycling'],['2027-01-22','Glass'],
  ]);
});

it('cannot send a historic island calendar key as a property', async () => {
  expect(await naHEileananSiarAdapter.getCollections({
    uprn:'Lewis and Harris',postcode:'HS2 9LU',display:'Area',
  })).toEqual([]);
});
