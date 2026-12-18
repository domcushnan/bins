import {expect,it} from 'vitest';
import {hackneyDates,hackneyOptions} from '../adapters/hackney';
const postcode='ZZ1 1ZZ';
const first={uprn:'90000000001',summary:'Example House',postcode};
const a={display:first.summary,uprn:first.uprn,postcode};
it('only offers matching Hackney properties with distinct identifiers',()=>{
  expect(hackneyOptions([first,first,{...first,postcode:'ZZ1 2ZZ'},{...first,uprn:''}],postcode)).toEqual([a]);
  expect(()=>hackneyOptions([first,{...first,summary:'Other'}],postcode)).toThrow();
});
it('checks the returned property and distinguishes residual waste from food and mixed recycling',()=>{
  const now=new Date('2026-12-18');
  const property={uprn:first.uprn,postCode:'ZZ11ZZ'};
  const collections=['Street Level Food Waste Service','Street Level Mixed Recycling Service','Street Level Residual Service','Commercial Food Waste','Unknown'].map(serviceName=>({serviceName,collectionDate:'2026-12-30T00:00:00'}));
  collections.push({...collections[0],collectionDate:'2026-12-12'},{...collections[1],collectionDate:'2027-02-30'},collections[0]);
  expect(hackneyDates({property,collections},a,now).map(c=>c.bin_type)).toEqual(['food','recycling','general']);
  expect(hackneyDates({property,collections},{...a,uprn:'90000000002'},now)).toEqual([]);
  expect(hackneyDates({property,collections},{...a,postcode:'ZZ1 9ZZ'},now)).toEqual([]);
});
