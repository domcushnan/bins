import {describe,expect,it} from 'vitest';
import {lookupPostcode} from '../postcodes';
import {legacySurreyArea} from '../surrey-routing';
import {surreyAreas,surreyLabel} from '../surrey';
import data from '../surrey-postcodes.json';
import coverage from '../coverage.json';
import councils from '../council-pages.json';

const examples={
 E07000207:'KT12 5DA', E07000208:'KT19 9QZ', E07000209:'GU1 2BA', E07000210:'RH4 2AX',
 E07000211:'RH2 7QH', E07000212:'TW20 8TA', E07000213:'TW15 2HD', E07000214:'GU15 4EL',
 E07000215:'RH8 0PA', E07000216:'GU7 1JU', E07000217:'GU22 7LD',
};
const provider=(postcode:string,admin_district:string,code='E06999999')=>async()=>Response.json({
  status:200,result:{postcode,admin_district,codes:{admin_district:code}},
});

describe('Surrey collection areas',()=>{
 it('preserves the provider until UK midnight and only remaps an exact successor match',async()=>{
   const pc='GU1 2BA';
   const api=provider(pc,'West Surrey');
   const before=await lookupPostcode(pc,api,new Date('2027-03-31T22:59:59Z'));
   expect(before).toMatchObject({match:{gss_code:'E06999999'}});
   const after=new Date('2027-03-31T23:00:00Z');
   expect(await lookupPostcode(pc,api,after)).toMatchObject({match:{gss_code:'E07000209',council_name:'West Surrey'}});
   expect(await lookupPostcode(pc,provider(pc,'East Surrey'),after)).toMatchObject({match:{gss_code:'E06999999'}});
   expect(await lookupPostcode(pc,provider(pc,'Guildford','E07000209'),after)).toMatchObject({match:{gss_code:'E07000209'}});
   expect(legacySurreyArea('GU1','West Surrey','2027-04-01')).toBeNull();
   expect(legacySurreyArea('SY22 6FG','West Surrey','2027-04-01')).toBeNull();
   expect(surreyLabel('E07000209','Guildford','2027-03-31')).toBe('Guildford');
   expect(surreyLabel('E07000209','Guildford','2027-04-01')).toBe('West Surrey Council · Guildford area');
 });
 it('retains the 11 sampled routes and has no ambiguous or unmapped directory entries',()=>{
   let total=0;
   const unique=new Set<string>();
   for(const area of Object.keys(examples) as (keyof typeof examples)[]){
     const council=surreyAreas[area][0]+' Council';
     expect(legacySurreyArea(examples[area].toLowerCase(),council,'2027-04-01')).toBe(area);
     for(const pc of data[area].split(' ')){
       if(legacySurreyArea(pc,council,'2027-04-01')!==area) throw new Error('Misrouted postcode');
       total++;
       unique.add(pc);
     }
   }
   expect(total).toBe(33659);
   expect(unique.size).toBe(total);
 });
 it('includes every original council once in the public browser check',()=>{
   expect(Object.keys(coverage.areas).sort()).toEqual(Object.keys(councils).sort());
   expect(Object.keys(coverage.areas)).toHaveLength(361);
   for(const area of Object.values(coverage.areas)){
     expect(Object.keys(area).sort()).toEqual(['name','result']);
     expect(['verified','partial','pending','estimates','unresolved','calendar']).toContain(area.result);
   }
 });
});
