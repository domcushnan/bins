import {expect,it} from 'vitest';
import {gwyneddCollections} from '../adapters/gwynedd';
import {standardContainers} from '../containers';

const parse=(text:string)=>gwyneddCollections('<section><h3>Waste collection</h3>Next collection dates: '+text+'</section>');
it('preserves both services on a single published day and separates the brown bins',()=>{
  const rows=parse('Blue box / food waste: Friday 01/01/2027 Green bin: Friday 08/01/2027 Brown bin (garden waste): Friday 05/02/2027');
  expect(rows.map(c=>[c.bin_type,c.date,c.frequency])).toEqual([
    ['food','2027-01-01','weekly'],['recycling','2027-01-01','weekly'],
    ['general','2027-01-08','three-weekly'],['garden','2027-02-05','fortnightly'],
  ]);
  expect(rows.map(c=>standardContainers('W06000002',c)[0].kind)).toEqual(['caddy','box','bin','bin']);
  expect(rows[3].notes).toBe('Subscribers only');
});
it('never adds food to a box-only line or duplicates a separate food date',()=>{
  expect(parse('Blue box: Friday 01/01/2027')).toHaveLength(1);
  expect(parse('Food waste: Friday 01/01/2027')[0].bin_type).toBe('food');
  expect(parse('Blue box / food waste: Friday 01/01/2027 Food waste: Friday 01/01/2027')).toHaveLength(2);
});
