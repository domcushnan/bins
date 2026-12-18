import {it,expect} from 'vitest';
import {readCopy,compareVisits,lifetime} from '../device-calendar';
import type {BinSchedule} from '../types';
const now=new Date('2027-06-20T23:15:00Z');
const home:BinSchedule={
  council:'Nottingham',gss_code:'E06000018',address:'12B Fictional Road, NG7 1NW',postcode:'NG7 1NW',
  uprn:'',provider:'binable',cached_at:'2027-06-20T22:05:00Z',expires_at:'2027-06-20T23:05:00Z',
  collections:['2027-06-20','2027-06-21','2027-06-28'].map(date=>({
    date,colour:'unknown',dateSource:'calendar',frequency:'unknown',bin_type:'general'})),
};
it('keeps only upcoming London dates, discarding foreign fields and identifiers',()=>{
  const copy=readCopy(JSON.stringify({...home,uprn:'bad',different:true}),now);
  expect(copy?.collections.map(c=>c.date)).toEqual(['2027-06-21','2027-06-28']);
  expect(copy?.uprn).toBe('');
  expect(copy).not.toHaveProperty('different');
});
it('expires from the provider check, rejects damaged or empty copies',()=>{
  expect(readCopy(JSON.stringify(home),new Date(Date.parse(home.cached_at)+lifetime))).toBeNull();
  expect(readCopy('{',now)).toBeNull();
  for(const update of [{postcode:'NG7 1NA'},{provider:'other'},{collections:[]},{collections:[home.collections[0]]},
    {collections:[{...home.collections[2],date:'2027-06-31'}]},{cached_at:'2027-06-21T00:00:00Z'}]){
    expect(readCopy(JSON.stringify({...home,...update}),now)).toBeNull();
  }
});
it('detects changes only at the same home and ignores elapsed visits and order',()=>{
  expect(compareVisits(home,{...home,collections:home.collections.slice(1).reverse()},now)).toEqual({added:0,missing:0});
  expect(compareVisits(home,{...home,address:'13 Sample Road, NG7 1NW'},now)).toBeNull();
  expect(compareVisits(home,{...home,collections:[{...home.collections[1],bin_type:'recycling'}]},now)).toEqual({added:1,missing:2});
});
