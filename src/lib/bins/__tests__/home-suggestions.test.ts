import {createHash} from 'node:crypto';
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
  ['NG2 4DL',27],['NG6 8JG',15],['NG6 9JB',48],['NG6 0AW',27],['NG7 3FF',5],
  ['NG3 1NE',6],['NG6 7FT',4],['NG6 7DX',12],['NG6 7DT',15],
  ['NG6 8JH',33],['NG11 8SR',24],['NG2 4JN',18],['NG6 8JE',40],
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

it.each([
  ['S12000036','EH4 6QB',48],['S12000036','EH12 8YA',45],['S12000036','EH6 5TE',45],
  ['E08000021','NE3 3UB',60],['E08000021','NE5 2NZ',66],
  ['E08000039','S10 4DA',52],['E08000039','S2 1UU',48],
  ['E07000086','SO50 8AH',44],['E07000086','SO50 8EN',42],
  ['E07000219','CV11 6ZE',49],
] as const)('offers unique numbered choices for %s %s with consent',(code,postcode,count)=>{
  const homes=homeSuggestions(code,postcode)??[];
  expect(homes).toHaveLength(count);
  expect(new Set(homes.map(h=>h.toLowerCase())).size).toBe(count);
  for(const home of homes){
    const [houseNumber,...parts]=home.split(' ');
    const request={code,postcode,houseNumber,street:parts.join(' ')};
    expect(requestSchema.safeParse(request).success).toBe(false);
    expect(requestSchema.safeParse({...request,consent:true}).success).toBe(true);
  }
});

it('omits the Sheffield label with two matches in the council picker',()=>{
  const pc='S10 4DA';
  const homes=homeSuggestions('E08000039',pc)!;
  expect(homes.map(label=>createHash('sha256').update(pc+'/'+label).digest('hex').slice(0,24)))
    .not.toContain('3ede3e09325747fd0fde48ef');
});

it.each([['NG11 8LJ',28,11],['NG7 1AR',4,2],['NG8 2DG',3,0]] as const)(
  'keeps letter suffixes in the exact Nottingham address sent for %s',(postcode,count,suffixes)=>{
    const code='E06000018';
    const homes=homeSuggestions(code,postcode)??[];
    expect(homes).toHaveLength(count);
    expect(new Set(homes.map(h=>h.toLowerCase())).size).toBe(count);
    expect(homes.filter(h=>/^\d+[A-Z] /.test(h))).toHaveLength(suffixes);
    for(const label of homes){
      const [houseNumber,...parts]=label.split(' ');
      const parsed=requestSchema.parse({postcode,code,houseNumber,street:parts.join(' '),consent:true});
      expect(parsed.houseNumber+' '+parsed.street).toBe(label);
    }
  });
