import {it,expect} from 'vitest';
import {brightonHomes,matchBrighton,brightonDates} from '../adapters/brighton-public';
import {brightonSearch,brightonSchema,requestSchema} from '../binable';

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

it('offers only unambiguous numbered Brighton labels with a matching postcode',()=>{
  const labels=['Select','11 Example Road, Hove, BN3 5DE','11 example road, Other, BN3 5DE',
    '12A  Example Road, Hove, BN3 5DE','Flat 1, 12 Example Road, Hove, BN3 5DE',
    '12 Example Road, Hove, BN3 5DD','Business, Hove, BN3 5DE'];
  expect(brightonHomes(labels,'BN3 5DE')).toEqual(['12A Example Road']);
  expect(matchBrighton(labels,'BN3 5DE','12A','Example Road')).toBe(3);
});
it.each(['BN3 5DE','BN41 2FE'])('checks %s only with the city council',postcode=>{
  const query={code:'E06000043',postcode,findHomes:true};
  const address={code:query.code,postcode,street:'Example Road',houseNumber:'12'};
  expect(brightonSearch.safeParse(query).success).toBe(true);
  expect(brightonSearch.safeParse({...query,street:'anything'}).success).toBe(false);
  expect(brightonSearch.safeParse({...query,postcode:'BN42 4ZZ'}).success).toBe(false);
  expect(brightonSchema.safeParse(address).success).toBe(true);
  expect(requestSchema.safeParse({...address,consent:true}).success).toBe(false);
});

it('keeps Brighton flats distinct by building and labels communal food separately',()=>{
  const pc='BN1 6AQ';
  const labels=['Flat 1, Parade House, Test Street, Brighton, BN1 6AQ',
    'Flat 1, Park House, Test Street, Brighton, BN1 6AQ'];
  expect(brightonHomes(labels,pc)).toEqual(['Flat 1, Parade House, Test Street','Flat 1, Park House, Test Street']);
  expect(matchBrighton(labels,pc,'Flat 1','Park House, Test Street')).toBe(1);
  expect(matchBrighton(labels,pc,'Flat 1','Test Street')).toBe(-1);
  expect(matchBrighton([...labels,labels[1]],pc,'Flat 1','Park House, Test Street')).toBe(-1);
  const flat={code:'E06000043',postcode:pc,houseNumber:'Flat 1',street:'Park House, Test Street'};
  expect(brightonSchema.safeParse(flat).success).toBe(true);
  expect(requestSchema.safeParse({...flat,consent:true}).success).toBe(false);
  expect(brightonDates([['Shared Food Waste','24 December 2026']],new Date('2026-12-19'))).toMatchObject([
    {bin_type:'food',notes:'Shared food waste',dateSource:'council'}]);
});
