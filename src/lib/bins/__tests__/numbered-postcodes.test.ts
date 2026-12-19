import {expect,it} from 'vitest';
import changes from '../../../../public/numbered-postcodes.json';
import {mapPoints} from '../powys-map';

it('offers each corrected property only under its corroborated postcode',async()=>{
  let count=0;
  for(const [gss_code,moves] of Object.entries(changes)){
    const lookup=(postcode:string)=>mapPoints({gss_code,postcode,council_name:'test',latitude:51,longitude:0});
    for(const [from,to,id] of moves){
      const old=await lookup(from);
      expect(old.some(o=>o.uprn==='pm-'+id)).toBe(false);
      const homes=await lookup(to);
      expect(homes.filter(o=>o.uprn==='pm-'+id && o.postcode===to && o.display.endsWith(', '+to))).toHaveLength(1);
      const numbers=homes.map(row=>row.display.split(' ')[0]);
      expect(new Set(numbers).size).toBe(numbers.length);
      count++;
    }
  }
  expect(count).toBe(629);
});

it('preserves unaffected Mid Sussex and Swale options',async()=>{
  for(const [gss_code,postcode,n] of [['E07000228','RH11 9AL',13],['E07000113','ME13 7EG',57]] as const){
    expect(await mapPoints({gss_code,postcode,council_name:'test',latitude:51,longitude:0})).toHaveLength(n);
  }
});

it('flags unresolved postcode conflicts without assigning a different address',async()=>{
  const lookup=await mapPoints({postcode:'CF83 2SB',gss_code:'W06000018',council_name:'Test',latitude:51.578505,longitude:-3.233601});
  expect(lookup.filter(x=>x.postcodeConflict)).toHaveLength(1);
  expect(lookup.filter(x=>!x.postcodeConflict)).toHaveLength(37);
});
