import {expect,it} from 'vitest';
import {binableEvents} from '../binable';
import {nottinghamDates} from '../nottingham-dates';
import {buildCalendar} from '../accounts/ics';
import {readCopy} from '../device-calendar';

const address={city:'Nottingham',country:'GB',zip:'NG22EA',street:'Example Lane',houseNumber:'9'};
const raw={provider:{name:'ReCollect'},address,collections:{
  residualWaste:{dates:['2026-12-24','2027-01-08']},
  reusableMaterials:{dates:['2027-01-01','2027-01-02','2027-01-15']},
}};
const now=new Date('2026-12-18T12:00:00Z');
const rows=binableEvents(raw,address,now);
it('isolates a disputed pair without guessing the replacement or dropping other dates',()=>{
  const result=nottinghamDates(rows,'2026-12-18');
  expect(result.newYearConflict).toEqual(['recycling']);
  expect(result.collections.map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-24','green'],['2027-01-08','green'],['2027-01-15','brown']]);
  const feed=buildCalendar({collections:rows,code:'E06000018',council:'Nottingham',now,uidSeed:'test',siteUrl:'https://example.org'});
  expect(feed).not.toMatch(/DTSTART;VALUE=DATE:2027010[12]/);
  expect(feed).toContain('DTSTART;VALUE=DATE:20261224');
  expect(nottinghamDates(rows.slice(1,2),'2026-12-18').collections).toHaveLength(1);
  expect(nottinghamDates([rows[1],{...rows[2],bin_type:'general'}],'2026-12-18').collections).toHaveLength(2);
});
it('still checks the conflict on the second day and expires it afterwards',()=>{
  const second=binableEvents(raw,address,new Date('2027-01-02T08:00Z'));
  expect(nottinghamDates(second,'2027-01-02').newYearConflict).toEqual(['recycling']);
  expect(nottinghamDates(second,'2027-01-03').newYearConflict).toBeUndefined();
  const saved={provider:'binable',gss_code:'E06000018',council:'Nottingham',postcode:'NG2 2EA',
    address:'9 Example Lane, NG2 2EA',uprn:'',cached_at:'2027-01-01T18:00:00Z',expires_at:'2027-01-01T19:00:00Z',collections:rows};
  for(const data of [saved,{...saved,...nottinghamDates(rows,'2027-01-01')}]){
    const restored=readCopy(JSON.stringify(data),new Date('2027-01-02T07:00Z'));
    expect(restored?.newYearConflict).toEqual(['recycling']);
    expect(restored?.collections.map(c=>c.date)).toEqual(['2027-01-08','2027-01-15']);
  }
});
