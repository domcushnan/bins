import {it,expect} from 'vitest';
import {matchBrighton,brightonDates} from '../adapters/brighton-public';
import {brightonSchema,requestSchema} from '../binable';

it('uses only a unique full Brighton number, street and postcode',()=>{
  const match=(a:string[])=>matchBrighton(a,'BN2 8RB','2','Test Road');
  const correct='2 TEST ROAD, Brighton, BN2 8RB';
  expect(match(['','2A Test Road, Brighton, BN2 8RB',correct])).toBe(2);
  expect(match([correct,correct])).toBe(-1);
  expect(match(['2 Test Road North, Brighton, BN2 8RB','2 Test Road, Brighton, BN2 8RR'])).toBe(-1);
});
it('validates the next collections and rejects unknown, previous or repeated services',()=>{
  const dates=(rows:string[][])=>brightonDates(rows,new Date('2026-12-18T20:00:00Z'));
  const food=['Food waste','19 December 2026'];
  expect(dates([['Garden Waste','11 January 2027'],food,['Recycling','02 January 2027'],['Refuse','24 December 2026']])
    .map(c=>c.bin_type)).toEqual(['food','general','recycling','garden']);
  for(const row of [food,['Recycling','14 December 2026'],['Unclear','24 December 2026'],['Refuse','bad']])
    expect(dates([row,food])).toEqual([]);
});
it('keeps a direct lookup separate from permission to use Binable',()=>{
  const address={code:'E06000043',postcode:'BN2 8RB',houseNumber:'2',street:'Test Road'};
  expect(brightonSchema.safeParse(address).success).toBe(true);
  expect(requestSchema.safeParse(address).success).toBe(false);
  expect(brightonSchema.safeParse({...address,code:'E06000018'}).success).toBe(false);
});
