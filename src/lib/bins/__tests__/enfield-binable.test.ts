import {it,expect} from 'vitest';
import {binableEvents,requestSchema,payload} from '../binable';
import {buildCalendar} from '../accounts/ics';
import {binableHorizon} from '../service-horizon';
import {homeSuggestions} from '../home-suggestions';
import {standardContainers} from '../containers';
import homes from '../../../../public/enfield-open.json';
import open from '../enfield-suggestions.json';

const code='E09000010',now=new Date('2026-12-19T10:00Z');
const input={code,street:'Test Street',houseNumber:'1',postcode:'EN2 8AS',consent:true};
const address=payload(requestSchema.parse(input));
const reply={address,provider:{name:'Enfield Council'},collections:{
  bio:{dates:['2026-12-16']},residualWaste:{dates:['2026-12-16']},reusableMaterials:{dates:['2026-12-23']},
}};
it('keeps only reported upcoming wheelie bins, with source and missing service notice',()=>{
  const rows=binableEvents(reply,address,now);
  expect(rows).toMatchObject([{date:'2026-12-23',bin_type:'recycling',dateSource:'calendar'}]);
  expect(standardContainers(code,rows[0])).toMatchObject([{lid:'blue',colour:null}]);
  expect(binableHorizon(rows,'2026-12-19',code)).toContain('General waste dates are missing');
  const feed=buildCalendar({code,now,council:'Enfield',collections:rows,uidSeed:'test',siteUrl:'https://example.org'});
  expect(feed).toContain('Binable');
  expect(feed).not.toContain('MY BIN.DAY');
  expect(binableEvents(reply,address,new Date('2026-12-24'))).toEqual([]);
});
it('rejects mismatches and never projects a bin from an ambiguous service or holiday',()=>{
  expect(binableEvents({...reply,provider:{name:'Enfield Council Other'}},address,now)).toEqual([]);
  expect(binableEvents(reply,{...address,houseNumber:'2'},now)).toEqual([]);
  const rows=binableEvents({...reply,collections:{
    bio:{dates:['2026-12-22']},residualWaste:{dates:['2026-12-25','2026-12-31','2027-01-09','2027-01-12']},
  }},address,now);
  expect(rows).toMatchObject([{date:'2027-01-12',bin_type:'general'}]);
  expect(standardContainers(code,rows[0])[0].alternative?.lid).toBe('grey');
});
it('limits opt-in to the advertised Enfield area and validates every open label',()=>{
  for(const changed of [{consent:false},{postcode:'EN3 1AA'},{postcode:'N14 6QH'},{code:'E06000018'}])
    expect(requestSchema.safeParse({...input,...changed}).success).toBe(false);
  const data:Record<string,string[]>=JSON.parse(open.buildings);
  expect(Object.keys(data)).toHaveLength(191);
  expect(Object.values(data).flat()).toHaveLength(1765);
  for(const [postcode,labels] of Object.entries(data)){
    expect(homeSuggestions(code,postcode)).toEqual(labels);
    expect(new Set(labels).size).toBe(labels.length);
    for(const label of labels){
      const [houseNumber,...street]=label.split(' ');
      expect(requestSchema.safeParse({...input,postcode,houseNumber,street:street.join(' ')}).success).toBe(true);
    }
  }
  expect(Object.keys(homes)).toContain('N14 6QH');
  expect(homeSuggestions(code,'N14 6QH')).toBeUndefined();
});
