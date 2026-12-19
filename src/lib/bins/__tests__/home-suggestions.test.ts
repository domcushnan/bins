import {it,expect} from 'vitest';
import {homeSuggestions} from '../home-suggestions';
import {requestSchema} from '../binable';
import {findAddresses} from '../client';

it('keeps open labels scoped to the postcode and compatible with the consent form',()=>{
  for(const [code,postcode] of [['E08000039','S10 1SN'],['E07000219','CV10 9EA'],['S12000036','EH13 0RQ'],['E08000021','NE3 1AS'],['E06000018','NG7 1NW'],['E06000018','NG11 8LZ']] as const){
    const homes=homeSuggestions(code,postcode)??[];
    expect(homes.length).toBeGreaterThan(1);
    expect(new Set(homes).size).toBe(homes.length);
    expect(homes.every(home=>{
      const [houseNumber,...parts]=home.split(' ');
      return requestSchema.safeParse({code,postcode,street:parts.join(' '),houseNumber,consent:true}).success;
    })).toBe(true);
  }
  expect(homeSuggestions('E06000018','NG11 8LZ')).toHaveLength(40);
  expect(homeSuggestions('E06000018','NE3 1AS')).toBeUndefined();
  expect(homeSuggestions('E08000021','constructor')).toBeUndefined();
});
it('preserves alternative address steps when open suggestions are included',async()=>{
  const addresses=[{display:'Manual reference',uprn:'',postcode:'NG7 1NW'}];
  const suggestions=['1 Example Street'];
  const result=await findAddresses('NG71NW',async()=>Response.json({gss_code:'E06000018',supported:true,addresses,suggestions}));
  expect(result).toMatchObject({kind:'addresses',addresses,suggestions});
});

it('suppresses Nottingham postcode conflicts while keeping verified neighbours',()=>{
  expect(homeSuggestions('E06000018','NG5 5HN')).toHaveLength(4);
  expect(homeSuggestions('E06000018','NG7 2DF')).toHaveLength(35);
  expect(homeSuggestions('E06000018','NG2 4JW')).toBeUndefined();
  expect(homeSuggestions('E06000018','NG2 2EA')).toHaveLength(35);
});

it('keeps only the corroborated part of mixed postcode lists',()=>{
  for(const [code,pc,count] of [
    ['E08000021','NE4 8LW',8],['S12000036','EH12 9EU',12],
    ['E07000219','CV10 9EQ',37],['E08000039','S8 9HB',39],['E07000086','SO53 5AY',18],
  ] as const) expect(homeSuggestions(code,pc)).toHaveLength(count);
  expect(homeSuggestions('E08000039','S2 4UN')).toBeUndefined();
  expect(homeSuggestions('E07000219','CV10 8DX')).toBeUndefined();
});

it.each([
  ['NG6 8JH',33],['NG11 8SR',22],['NG2 4JN',18],['NG6 8JE',40],
] as const)('offers Nottingham homes corroborated by the postcode directory for %s',(postcode,count)=>{
  const code='E06000018';
  const homes=homeSuggestions(code,postcode)??[];
  expect(homes).toHaveLength(count);
  expect(new Set(homes.map(home=>home.toLowerCase())).size).toBe(count);
  for(const home of homes){
    const [houseNumber,...street]=home.split(' ');
    expect(requestSchema.safeParse({code,postcode,houseNumber,street:street.join(' '),consent:true}).success).toBe(true);
  }
});
